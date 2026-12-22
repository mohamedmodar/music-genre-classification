import { HttpStatus, Injectable } from "@nestjs/common";
import { type Analysis, AnalysisStatus, type AnalysisSegment, type Genre, Prisma, type Prediction } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AppError } from "../common/app-error";
import { GENRES, MlClient } from "../ml/ml.client";
import { PendingAudioStore } from "../storage/pending-audio.store";
import type { ListQuery } from "./analyses.schemas";
import { STORE_TX_OPTIONS, storeResult } from "./analysis-result";
import { checkUpload } from "./audio-file";

/** API shape of an analysis without its per-genre scores and slices (list rows). */
export interface AnalysisSummaryDto {
  id: string;
  originalFilename: string;
  fileSize: number;
  durationSec: number | null;
  predictedGenre: Genre | null;
  /** The user's own choice; overrides predictedGenre in filters and statistics. */
  correctedGenre: Genre | null;
  topConfidence: number | null;
  modelVersion: string | null;
  status: "queued" | "processing" | "completed" | "failed";
  errorCode: string | null;
  createdAt: string;
  /** Set when the track was uploaded as part of a playlist. */
  playlistId: string | null;
}

export interface AnalysisDto extends AnalysisSummaryDto {
  predictions: { genre: Genre; confidence: number }[];
  segments: { index: number; startSec: number; endSec: number; genre: Genre; confidence: number }[];
}

export const toSummary = (a: Analysis): AnalysisSummaryDto => ({
  id: a.id,
  originalFilename: a.originalFilename,
  fileSize: a.fileSize,
  durationSec: a.durationSec,
  predictedGenre: a.predictedGenre,
  correctedGenre: a.correctedGenre,
  topConfidence: a.topConfidence,
  modelVersion: a.modelVersion,
  status: a.status.toLowerCase() as AnalysisSummaryDto["status"],
  errorCode: a.errorCode,
  createdAt: a.createdAt.toISOString(),
  playlistId: a.playlistId,
});

const toDetail = (a: Analysis & { predictions: Prediction[]; segments: AnalysisSegment[] }): AnalysisDto => ({
  ...toSummary(a),
  predictions: [...a.predictions].sort((x, y) => y.confidence - x.confidence).map(({ genre, confidence }) => ({ genre, confidence })),
  segments: [...a.segments].sort((x, y) => x.index - y.index).map(({ index, startSec, endSec, genre, confidence }) => ({ index, startSec, endSec, genre, confidence })),
});

const ORDER: Record<ListQuery["sort"], Prisma.AnalysisOrderByWithRelationInput[]> = {
  "createdAt:desc": [{ createdAt: "desc" }],
  "createdAt:asc": [{ createdAt: "asc" }],
  "confidence:desc": [{ topConfidence: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
};

@Injectable()
export class AnalysesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ml: MlClient,
    private readonly store: PendingAudioStore,
  ) {}

  /**
   * Records the upload as PROCESSING, asks the ML service, then stores the result (or the failure).
   * The audio itself is never written to disk or kept after the request.
   */
  async create(userId: string, file: Express.Multer.File | undefined): Promise<AnalysisDto> {
    const { buffer, size, filename } = checkUpload(file);
    const pending = await this.prisma.analysis.create({ data: { userId, originalFilename: filename, fileSize: size } });

    let result;
    try {
      result = await this.ml.predict(buffer, filename);
    } catch (e) {
      await this.prisma.analysis.update({
        where: { id: pending.id },
        data: { status: AnalysisStatus.FAILED, errorCode: e instanceof AppError ? e.code : "INTERNAL_ERROR" },
      });
      throw e;
    }

    try {
      const saved = await this.prisma.$transaction((tx) => storeResult(tx, pending.id, result), STORE_TX_OPTIONS);
      return toDetail(saved);
    } catch (e) {
      // Prisma can report a failed commit that Postgres actually made. Don't show an error for a saved result.
      const stored = await this.prisma.analysis.findFirst({
        where: { id: pending.id, status: AnalysisStatus.COMPLETED },
        include: { predictions: true, segments: true },
      });
      if (stored) return toDetail(stored);
      await this.prisma.analysis.updateMany({
        where: { id: pending.id, status: AnalysisStatus.PROCESSING },
        data: { status: AnalysisStatus.FAILED, errorCode: "INTERNAL_ERROR" },
      });
      throw e;
    }
  }

  async list(userId: string, q: ListQuery) {
    const where: Prisma.AnalysisWhereInput = {
      userId,
      ...(q.genre && { OR: [{ correctedGenre: q.genre }, { correctedGenre: null, predictedGenre: q.genre }] }),
      ...(q.status && { status: q.status.toUpperCase() as AnalysisStatus }),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.analysis.count({ where }),
      this.prisma.analysis.findMany({ where, orderBy: ORDER[q.sort], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    return {
      items: rows.map(toSummary),
      meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
    };
  }

  /** Another user's analysis is reported as not found, so its existence isn't revealed. */
  async get(userId: string, id: string): Promise<AnalysisDto> {
    const a = await this.prisma.analysis.findFirst({ where: { id, userId }, include: { predictions: true, segments: true } });
    if (!a) throw AppError.notFound("This analysis");
    return toDetail(a);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.analysis.deleteMany({ where: { id, userId } });
    if (count === 0) throw AppError.notFound("This analysis");
    await this.store.remove(id); // only there while a playlist track is waiting
  }

  /**
   * Records the user's own genre, or clears it with null. The model's prediction is kept as it was.
   * Choosing the model's own answer is stored too: it confirms a track that was filed under "not sure".
   */
  async correctGenre(userId: string, id: string, correctedGenre: Genre | null): Promise<AnalysisSummaryDto> {
    const a = await this.prisma.analysis.findFirst({ where: { id, userId } });
    if (!a) throw AppError.notFound("This analysis");
    if (a.status !== AnalysisStatus.COMPLETED) {
      throw new AppError(HttpStatus.CONFLICT, "NOT_READY", "Only a track that has been analyzed can be moved to another genre.");
    }
    return toSummary(await this.prisma.analysis.update({ where: { id }, data: { correctedGenre } }));
  }

  async stats(userId: string) {
    const completed = { userId, status: AnalysisStatus.COMPLETED };
    const [totalAnalyses, groups, recent] = await this.prisma.$transaction([
      this.prisma.analysis.count({ where: completed }),
      this.prisma.analysis.groupBy({ by: ["predictedGenre", "correctedGenre"], where: completed, _count: { _all: true }, orderBy: { predictedGenre: "asc" } }),
      this.prisma.analysis.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 5 }),
    ]);
    const counts = new Map<Genre | null, number>();
    for (const g of groups) {
      const genre = g.correctedGenre ?? g.predictedGenre;
      counts.set(genre, (counts.get(genre) ?? 0) + (g._count as { _all: number })._all);
    }
    const genreDistribution = GENRES.map((genre) => ({ genre, count: counts.get(genre) ?? 0 }));
    const top = [...genreDistribution].sort((a, b) => b.count - a.count)[0];
    return {
      totalAnalyses,
      topGenre: top && top.count > 0 ? top : null,
      genreDistribution,
      recent: recent.map(toSummary),
    };
  }
}

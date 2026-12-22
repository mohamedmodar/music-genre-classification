import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { type Analysis, AnalysisStatus, type Playlist, type Prisma } from "@prisma/client";
import { type AnalysisSummaryDto, toSummary } from "../analyses/analyses.service";
import { checkUpload, cleanSourcePath } from "../analyses/audio-file";
import { AppError } from "../common/app-error";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { PrismaService } from "../prisma/prisma.service";
import { PendingAudioStore } from "../storage/pending-audio.store";
import { PlaylistWorker } from "./playlist.worker";
import type { ListPlaylists } from "./playlists.schemas";

/** Waiting audio takes disk space, so one user can't queue an unlimited amount. */
const MAX_WAITING_PER_USER = 100;

export interface PlaylistCounts {
  total: number;
  queued: number;
  processing: number;
  completed: number;
  failed: number;
  /** Completed, but the model's confidence is below the cut-off and the user hasn't chosen a genre. */
  unsure: number;
}

export interface PlaylistSummaryDto {
  id: string;
  name: string;
  createdAt: string;
  counts: PlaylistCounts;
}

export interface PlaylistTrackDto extends AnalysisSummaryDto {
  sourcePath: string | null;
  unsure: boolean;
}

export interface PlaylistDto extends PlaylistSummaryDto {
  /** In upload order. */
  tracks: PlaylistTrackDto[];
}

type CountFields = Pick<Analysis, "status" | "topConfidence" | "correctedGenre">;

@Injectable()
export class PlaylistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: PendingAudioStore,
    private readonly worker: PlaylistWorker,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async create(userId: string, name: string): Promise<PlaylistSummaryDto> {
    return this.summary(await this.prisma.playlist.create({ data: { userId, name } }), []);
  }

  async list(userId: string, { page, pageSize }: ListPlaylists) {
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.playlist.count({ where: { userId } }),
      this.prisma.playlist.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { tracks: { select: { status: true, topConfidence: true, correctedGenre: true } } },
      }),
    ]);
    return {
      items: rows.map((p) => this.summary(p, p.tracks)),
      meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    };
  }

  async get(userId: string, id: string): Promise<PlaylistDto> {
    const p = await this.prisma.playlist.findFirst({
      where: { id, userId },
      include: { tracks: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    });
    if (!p) throw AppError.notFound("This playlist");
    return { ...this.summary(p, p.tracks), tracks: p.tracks.map((t) => this.track(t)) };
  }

  /** Stores the audio, queues the track and returns at once; the worker classifies it later. */
  async addTrack(userId: string, playlistId: string, file: Express.Multer.File | undefined, path?: string): Promise<PlaylistTrackDto> {
    const upload = checkUpload(file);
    const id = randomUUID();
    // File first: a queued row always has its audio. If the row can't be added, the file is removed again.
    await this.store.write(id, upload.buffer);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await this.lockOwned(tx, userId, playlistId); // parallel uploads can't slip past the limit together
        const max = this.config.PLAYLIST_MAX_TRACKS;
        if ((await tx.analysis.count({ where: { playlistId } })) >= max) {
          throw new AppError(HttpStatus.CONFLICT, "PLAYLIST_FULL", `A playlist can hold ${max} tracks. Start another one for the rest.`);
        }
        if ((await tx.analysis.count({ where: { userId, status: AnalysisStatus.QUEUED } })) >= MAX_WAITING_PER_USER) {
          throw new AppError(HttpStatus.CONFLICT, "QUEUE_FULL", "Too many of your tracks are already waiting. Try again when some have finished.");
        }
        return tx.analysis.create({
          data: {
            id,
            userId,
            playlistId,
            originalFilename: upload.filename,
            sourcePath: path ? cleanSourcePath(path) : null,
            fileSize: upload.size,
            status: AnalysisStatus.QUEUED,
          },
        });
      });
      this.worker.wake();
      return this.track(row);
    } catch (e) {
      await this.store.remove(id);
      throw e;
    }
  }

  /** Deletes the playlist with its tracks, their results and any audio still waiting. */
  async remove(userId: string, id: string): Promise<void> {
    const waiting = await this.prisma.$transaction(async (tx) => {
      await this.lockOwned(tx, userId, id);
      const rows = await tx.analysis.findMany({
        where: { playlistId: id, status: { in: [AnalysisStatus.QUEUED, AnalysisStatus.PROCESSING] } },
        select: { id: true },
      });
      await tx.playlist.delete({ where: { id } });
      return rows.map((r) => r.id);
    });
    await this.store.remove(...waiting);
  }

  /** Another user's playlist is reported as not found, so its existence isn't revealed. */
  private async lockOwned(tx: Prisma.TransactionClient, userId: string, id: string): Promise<void> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id FROM "Playlist" WHERE id = ${id}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`;
    if (rows.length === 0) throw AppError.notFound("This playlist");
  }

  private isUnsure(t: CountFields): boolean {
    return t.status === AnalysisStatus.COMPLETED && t.correctedGenre === null && (t.topConfidence ?? 0) < this.config.UNSURE_BELOW;
  }

  private track(t: Analysis): PlaylistTrackDto {
    return { ...toSummary(t), sourcePath: t.sourcePath, unsure: this.isUnsure(t) };
  }

  private summary(p: Playlist, tracks: CountFields[]): PlaylistSummaryDto {
    const count = (s: AnalysisStatus) => tracks.filter((t) => t.status === s).length;
    return {
      id: p.id,
      name: p.name,
      createdAt: p.createdAt.toISOString(),
      counts: {
        total: tracks.length,
        queued: count(AnalysisStatus.QUEUED),
        processing: count(AnalysisStatus.PROCESSING),
        completed: count(AnalysisStatus.COMPLETED),
        failed: count(AnalysisStatus.FAILED),
        unsure: tracks.filter((t) => this.isUnsure(t)).length,
      },
    };
  }
}

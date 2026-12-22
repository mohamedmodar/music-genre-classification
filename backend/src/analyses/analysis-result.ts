import { AnalysisStatus, type Prisma } from "@prisma/client";
import type { MlPrediction } from "../ml/ml.client";

/**
 * Transaction limits for storeResult. Prisma's 5 s default was too tight for the first request after
 * start-up in Docker while the ML service was busy: Postgres committed, but Prisma reported a timeout
 * and the user saw an error for a result that had been saved.
 */
export const STORE_TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 } as const;

/** Stores a model result. Call inside a transaction: an analysis is never COMPLETED without its scores and slices. */
export async function storeResult(tx: Prisma.TransactionClient, analysisId: string, result: MlPrediction) {
  await tx.prediction.createMany({ data: result.predictions.map((p) => ({ analysisId, ...p })) });
  await tx.analysisSegment.createMany({ data: result.segments.map((s) => ({ analysisId, ...s })) });
  return tx.analysis.update({
    where: { id: analysisId },
    data: {
      status: AnalysisStatus.COMPLETED,
      predictedGenre: result.predictedGenre,
      topConfidence: result.confidence,
      modelVersion: result.modelVersion,
      durationSec: result.durationSec,
      lockedAt: null,
    },
    include: { predictions: true, segments: true },
  });
}

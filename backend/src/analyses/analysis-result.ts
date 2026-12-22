import { AnalysisStatus, type Prisma } from "@prisma/client";
import type { MlPrediction } from "../ml/ml.client";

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

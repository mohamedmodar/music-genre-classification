import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { AppError, type ErrorCode } from "../common/app-error";

export const GENRES = ["blues", "classical", "country", "disco", "hiphop", "jazz", "metal", "pop", "reggae", "rock"] as const;
const genre = z.enum(GENRES);

/** The ML service's /predict response. Validated, because a malformed result must never be stored. */
const predictionSchema = z.object({
  predictedGenre: genre,
  confidence: z.number().min(0).max(1),
  predictions: z.array(z.object({ genre, confidence: z.number().min(0).max(1) })).length(GENRES.length),
  segments: z.array(z.object({
    index: z.number().int().nonnegative(),
    startSec: z.number().nonnegative(),
    endSec: z.number().positive(),
    genre,
    confidence: z.number().min(0).max(1),
  })).min(1),
  modelVersion: z.string().min(1).max(64),
  durationSec: z.number().positive(),
});

export type MlPrediction = z.infer<typeof predictionSchema>;

/** ML-service errors that describe the user's file. Their messages are written for end users. */
const PASS_THROUGH: Partial<Record<string, { status: HttpStatus; code: ErrorCode }>> = {
  AUDIO_EMPTY: { status: HttpStatus.BAD_REQUEST, code: "AUDIO_EMPTY" },
  UNSUPPORTED_MEDIA: { status: HttpStatus.UNSUPPORTED_MEDIA_TYPE, code: "UNSUPPORTED_MEDIA" },
  FILE_TOO_LARGE: { status: HttpStatus.PAYLOAD_TOO_LARGE, code: "FILE_TOO_LARGE" },
  AUDIO_UNREADABLE: { status: HttpStatus.UNPROCESSABLE_ENTITY, code: "AUDIO_UNREADABLE" },
  AUDIO_TOO_SHORT: { status: HttpStatus.UNPROCESSABLE_ENTITY, code: "AUDIO_TOO_SHORT" },
  AUDIO_TOO_LONG: { status: HttpStatus.UNPROCESSABLE_ENTITY, code: "AUDIO_TOO_LONG" },
};

export const mlUnavailable = () =>
  new AppError(HttpStatus.SERVICE_UNAVAILABLE, "ML_UNAVAILABLE", "Genre analysis is unavailable right now. Try again in a few minutes.");

@Injectable()
export class MlClient {
  private readonly log = new Logger(MlClient.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** `excerptSec` analyses only that many seconds from the middle of the track. */
  async predict(file: Buffer, filename: string, opts: { excerptSec?: number } = {}): Promise<MlPrediction> {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file)]), filename);

    const url = new URL("/predict", this.config.ML_SERVICE_URL);
    if (opts.excerptSec) url.searchParams.set("excerptSec", String(opts.excerptSec));

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(this.config.ML_TIMEOUT_MS),
      });
    } catch (e) {
      this.log.error(`ML service unreachable: ${(e as Error).message}`);
      throw mlUnavailable();
    }

    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (body as { error?: { code?: string; message?: string } } | null)?.error;
      const mapped = err?.code ? PASS_THROUGH[err.code] : undefined;
      if (mapped && err?.message) throw new AppError(mapped.status, mapped.code, err.message);
      this.log.error(`ML service error ${res.status}: ${err?.code ?? "no code"}`);
      throw mlUnavailable();
    }

    const parsed = predictionSchema.safeParse(body);
    if (!parsed.success) {
      this.log.error(`ML service returned an invalid prediction: ${parsed.error.issues[0]?.message}`);
      throw mlUnavailable();
    }
    return parsed.data;
  }

  async isHealthy(): Promise<boolean> {
    try {
      const res = await fetch(new URL("/health", this.config.ML_SERVICE_URL), { signal: AbortSignal.timeout(3000) });
      return res.ok;
    } catch {
      return false;
    }
  }
}

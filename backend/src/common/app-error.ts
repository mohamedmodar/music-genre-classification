import { HttpStatus } from "@nestjs/common";

export type ErrorCode =
  | "VALIDATION_ERROR" | "UNAUTHORIZED" | "NOT_FOUND" | "EMAIL_TAKEN"
  | "FILE_TOO_LARGE" | "UNSUPPORTED_MEDIA" | "AUDIO_EMPTY" | "AUDIO_UNREADABLE" | "AUDIO_TOO_SHORT" | "AUDIO_TOO_LONG"
  | "PLAYLIST_FULL" | "QUEUE_FULL" | "NOT_READY"
  | "RATE_LIMITED" | "ML_UNAVAILABLE" | "INTERNAL_ERROR";

/** An error whose code and message are safe to send to the client. */
export class AppError extends Error {
  constructor(
    readonly status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }

  static notFound(what = "This item") {
    return new AppError(HttpStatus.NOT_FOUND, "NOT_FOUND", `${what} doesn't exist, or it was deleted.`);
  }

  static unauthorized(message = "Log in to continue.") {
    return new AppError(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", message);
  }
}

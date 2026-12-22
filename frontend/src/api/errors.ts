export type ApiErrorCode =
  | "VALIDATION_ERROR" | "UNAUTHORIZED" | "NOT_FOUND" | "EMAIL_TAKEN"
  | "FILE_TOO_LARGE" | "UNSUPPORTED_MEDIA" | "AUDIO_UNREADABLE" | "AUDIO_TOO_SHORT" | "AUDIO_TOO_LONG"
  | "PLAYLIST_FULL" | "QUEUE_FULL" | "NOT_READY"
  | "RATE_LIMITED" | "ML_UNAVAILABLE" | "NETWORK_ERROR" | "INTERNAL_ERROR";

export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode | (string & {}),
    message: string,
    public readonly status = 0,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Turns anything thrown into a sentence a person can act on. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong on our side. Try again in a moment.";
}

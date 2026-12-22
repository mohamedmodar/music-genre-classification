const FAILURE_REASONS: Record<string, string> = {
  AUDIO_UNREADABLE: "The file couldn't be decoded as audio. It may be damaged; export it again and retry.",
  AUDIO_TOO_SHORT: "The audio was shorter than one 3-second slice.",
  AUDIO_TOO_LONG: "The audio was longer than the upload limit.",
  AUDIO_EMPTY: "The file was empty.",
  UNSUPPORTED_MEDIA: "The file wasn't in a supported format (WAV, MP3, FLAC or OGG).",
  ML_UNAVAILABLE: "Genre analysis was unavailable at the time. Upload the file again to retry.",
};

export function failureReason(code: string | null): string {
  return (code && FAILURE_REASONS[code]) || "Something went wrong while analyzing it. Upload the file again to retry.";
}

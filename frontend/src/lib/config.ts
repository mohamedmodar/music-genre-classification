const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export const config = {
  apiMode: (import.meta.env.VITE_API_MODE === "http" ? "http" : "mock") as "http" | "mock",
  apiBase: "/api/v1",
  maxUploadBytes: num(import.meta.env.VITE_MAX_UPLOAD_MB, 20) * 1024 * 1024,
  maxDurationSec: num(import.meta.env.VITE_MAX_DURATION_SEC, 600),
  /** Must match the backend's PLAYLIST_MAX_TRACKS. */
  maxPlaylistTracks: num(import.meta.env.VITE_PLAYLIST_MAX_TRACKS, 50),
  /** The model classifies 3-second windows, so anything shorter has nothing to classify. */
  minDurationSec: 3,
  sliceSec: 3,
} as const;

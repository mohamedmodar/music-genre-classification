import type { AnalysisSummary, PlaylistTrack } from "@/api";
import { GENRES, type Genre } from "./genres";

/** The genre a track is filed under: the user's choice if they made one, otherwise the model's. */
export const filedGenre = (a: Pick<AnalysisSummary, "correctedGenre" | "predictedGenre">): Genre | null =>
  a.correctedGenre ?? a.predictedGenre;

export interface SortedTracks {
  /** Genres that have tracks, fullest first. */
  genres: { genre: Genre; tracks: PlaylistTrack[] }[];
  unsure: PlaylistTrack[];
  failed: PlaylistTrack[];
  waiting: PlaylistTrack[];
}

export function sortTracks(tracks: PlaylistTrack[]): SortedTracks {
  const done = tracks.filter((t) => t.status === "completed");
  const sure = done.filter((t) => !t.unsure);
  return {
    genres: GENRES.map((genre) => ({ genre, tracks: sure.filter((t) => filedGenre(t) === genre) }))
      .filter((g) => g.tracks.length > 0)
      .sort((a, b) => b.tracks.length - a.tracks.length),
    unsure: done.filter((t) => t.unsure),
    failed: tracks.filter((t) => t.status === "failed"),
    waiting: tracks.filter((t) => t.status === "queued" || t.status === "processing"),
  };
}

/** An extended M3U playlist. Paths are relative, so the file works from inside the user's music folder. */
export function toM3u(tracks: Pick<PlaylistTrack, "originalFilename" | "sourcePath" | "durationSec">[]): string {
  const lines = tracks.flatMap((t) => [
    `#EXTINF:${t.durationSec === null ? -1 : Math.round(t.durationSec)},${t.originalFilename.replace(/\.[^.]+$/, "")}`,
    t.sourcePath ?? t.originalFilename,
  ]);
  return ["#EXTM3U", ...lines, ""].join("\n");
}

/** A name that is safe as a filename on Windows, macOS and Linux. */
export const safeFilename = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim() || "playlist";

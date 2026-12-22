// Shared API contract. The Node backend must return exactly these shapes.
// See IMPLEMENTATION_PLAN.md, "API contract".
import type { Genre } from "@/lib/genres";

export interface User {
  id: string;
  email: string;
  createdAt: string;
}

export interface AuthPayload {
  user: User;
  accessToken: string;
}

export type AnalysisStatus = "queued" | "processing" | "completed" | "failed";

export interface GenreScore {
  genre: Genre;
  /** The classifier's score averaged over slices, 0..1. Not a calibrated probability. */
  confidence: number;
}

export interface Segment {
  index: number;
  startSec: number;
  endSec: number;
  genre: Genre;
  confidence: number;
}

export interface Analysis {
  id: string;
  originalFilename: string;
  fileSize: number;
  /** Null when the file could not be decoded. */
  durationSec: number | null;
  predictedGenre: Genre | null;
  /** The user's own choice. The model's answer stays in predictedGenre. */
  correctedGenre: Genre | null;
  topConfidence: number | null;
  modelVersion: string | null;
  status: AnalysisStatus;
  /** Why a failed analysis failed, e.g. AUDIO_UNREADABLE. */
  errorCode: string | null;
  createdAt: string;
  playlistId: string | null;
  /** Sorted by confidence, descending. */
  predictions: GenreScore[];
  segments: Segment[];
}

export type AnalysisSummary = Omit<Analysis, "predictions" | "segments">;

export type AnalysisSort = "createdAt:desc" | "createdAt:asc" | "confidence:desc";

export interface AnalysisListQuery {
  page: number;
  pageSize: number;
  genre?: Genre;
  sort: AnalysisSort;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  items: T[];
  meta: PageMeta;
}

export interface AnalysisStats {
  totalAnalyses: number;
  topGenre: { genre: Genre; count: number } | null;
  /** One entry per genre, including zero counts. */
  genreDistribution: { genre: Genre; count: number }[];
  recent: AnalysisSummary[];
}

export interface PlaylistTrack extends AnalysisSummary {
  /** Path inside the folder the user picked; used in exported playlists. */
  sourcePath: string | null;
  /** The model's confidence was too low to file this track, and the user hasn't picked a genre. */
  unsure: boolean;
}

export interface PlaylistSummary {
  id: string;
  name: string;
  createdAt: string;
  counts: { total: number; queued: number; processing: number; completed: number; failed: number; unsure: number };
}

export interface Playlist extends PlaylistSummary {
  /** In upload order. */
  tracks: PlaylistTrack[];
}

export interface Credentials {
  email: string;
  password: string;
}

/** The surface both adapters implement. */
export interface ApiClient {
  register(c: Credentials): Promise<AuthPayload>;
  login(c: Credentials): Promise<AuthPayload>;
  refresh(): Promise<AuthPayload>;
  logout(): Promise<void>;
  me(): Promise<User>;
  createAnalysis(file: File, signal?: AbortSignal): Promise<Analysis>;
  listAnalyses(q: AnalysisListQuery): Promise<Paginated<AnalysisSummary>>;
  getAnalysis(id: string): Promise<Analysis>;
  deleteAnalysis(id: string): Promise<void>;
  getStats(): Promise<AnalysisStats>;
  /** null goes back to the model's genre. */
  correctGenre(id: string, genre: Genre | null): Promise<AnalysisSummary>;
  createPlaylist(name: string): Promise<PlaylistSummary>;
  listPlaylists(q: { page: number; pageSize: number }): Promise<Paginated<PlaylistSummary>>;
  getPlaylist(id: string): Promise<Playlist>;
  /** Returns once the track is queued; poll getPlaylist for its result. */
  addTrack(playlistId: string, file: File, path: string): Promise<PlaylistTrack>;
  deletePlaylist(id: string): Promise<void>;
}

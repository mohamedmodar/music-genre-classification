// DEVELOPMENT-ONLY adapter. Runs the whole API in the browser against
// localStorage so the UI can be built before the backend exists.
// Predictions here are SIMULATED from a hash of the file's bytes: they are
// deterministic per file but carry no information about the music.
// File size and duration are real (read from the file by the browser).
import { config } from "@/lib/config";
import { GENRES, type Genre } from "@/lib/genres";
import { probeDuration, readHead } from "@/lib/audio";
import { checkDuration, checkFile } from "@/lib/uploadValidation";
import { ApiError } from "./errors";
import { session } from "./session";
import type { Analysis, AnalysisStats, AnalysisSummary, ApiClient, AuthPayload, GenreScore, Playlist, PlaylistSummary, PlaylistTrack, Segment, User } from "./types";

export const MOCK_MODEL_VERSION = "simulated (no model)";

interface StoredUser extends User {
  passwordHash: string;
}
interface StoredAnalysis extends Analysis {
  userId: string;
  sourcePath?: string;
}
interface StoredPlaylist extends Omit<PlaylistSummary, "counts"> {
  userId: string;
}

/** Same cut-off as the backend's UNSURE_BELOW default. */
const UNSURE_BELOW = 0.55;

const KEY = { users: "tunetag.mock.users", analyses: "tunetag.mock.analyses", playlists: "tunetag.mock.playlists", session: "tunetag.mock.session" };

const load = <T,>(k: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "") as T;
  } catch {
    return fallback;
  }
};
const save = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

const users = () => load<StoredUser[]>(KEY.users, []);
const analyses = () => load<StoredAnalysis[]>(KEY.analyses, []);
const playlists = () => load<StoredPlaylist[]>(KEY.playlists, []);
const filedAs = (a: StoredAnalysis) => a.correctedGenre ?? a.predictedGenre;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    });
  });

async function sha256(data: BufferSource | string): Promise<Uint8Array> {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

const publicUser = ({ passwordHash: _ph, ...u }: StoredUser): User => u;

function currentUserId(): string {
  const s = load<{ userId: string } | null>(KEY.session, null);
  if (!s || session.token !== `mock.${s.userId}`) throw new ApiError("UNAUTHORIZED", "Log in to continue.", 401);
  return s.userId;
}

function issue(u: StoredUser): AuthPayload {
  const accessToken = `mock.${u.id}`;
  session.set(accessToken);
  save(KEY.session, { userId: u.id });
  return { user: publicUser(u), accessToken };
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fake per-slice scores that add up to 1 (multiples of 0.01). */
function simulate(seedBytes: Uint8Array, durationSec: number) {
  const rand = mulberry32(seedBytes.reduce((a, b, i) => a + b * (i + 1) * 2654435761, 0));
  const pick = () => GENRES[Math.floor(rand() * GENRES.length)] as Genre;
  const dominant = pick();
  const runnerUp = pick();
  const count = Math.max(1, Math.floor(durationSec / config.sliceSec));

  const segments: Segment[] = [];
  const totals = Object.fromEntries(GENRES.map((g) => [g, 0])) as Record<Genre, number>;
  for (let i = 0; i < count; i++) {
    const lead = rand() < 0.68 ? dominant : rand() < 0.6 ? runnerUp : pick();
    const w = GENRES.map((g) => rand() ** 3 + (g === lead ? 1.2 + rand() : 0));
    const sum = w.reduce((a, b) => a + b, 0);
    const votes = w.map((x) => Math.round((x / sum) * 100));
    let best = 0;
    GENRES.forEach((g, k) => {
      totals[g] += votes[k]! / 100;
      if (votes[k]! > votes[best]!) best = k;
    });
    segments.push({
      index: i,
      startSec: i * config.sliceSec,
      endSec: (i + 1) * config.sliceSec,
      genre: GENRES[best]!,
      confidence: votes[best]! / 100,
    });
  }
  const predictions: GenreScore[] = GENRES.map((g) => ({ genre: g, confidence: Math.round((totals[g] / count) * 1000) / 1000 }))
    .sort((a, b) => b.confidence - a.confidence);
  return { segments, predictions };
}

const summarize = ({ predictions: _p, segments: _s, userId: _u, sourcePath: _sp, ...rest }: StoredAnalysis): AnalysisSummary => rest;
const strip = ({ userId: _u, sourcePath: _sp, ...rest }: StoredAnalysis): Analysis => rest;

const toTrack = (a: StoredAnalysis): PlaylistTrack => ({
  ...summarize(a),
  sourcePath: a.sourcePath ?? null,
  unsure: !a.correctedGenre && (a.topConfidence ?? 0) < UNSURE_BELOW,
});

function toPlaylist({ userId: _u, ...p }: StoredPlaylist): Playlist {
  const tracks = analyses().filter((a) => a.playlistId === p.id).map(toTrack).reverse();
  return {
    ...p,
    counts: { total: tracks.length, queued: 0, processing: 0, completed: tracks.length, failed: 0, unsure: tracks.filter((t) => t.unsure).length },
    tracks,
  };
}

function ownPlaylist(id: string): StoredPlaylist {
  const userId = currentUserId();
  const p = playlists().find((x) => x.id === id && x.userId === userId);
  if (!p) throw new ApiError("NOT_FOUND", "This playlist doesn't exist, or it was deleted.", 404);
  return p;
}

export const mockClient: ApiClient = {
  async register({ email, password }) {
    await wait(400);
    const all = users();
    const norm = email.trim().toLowerCase();
    if (all.some((u) => u.email === norm)) throw new ApiError("EMAIL_TAKEN", "An account with this email already exists. Log in instead.", 409);
    const u: StoredUser = { id: crypto.randomUUID(), email: norm, createdAt: new Date().toISOString(), passwordHash: hex(await sha256(`${norm}:${password}`)) };
    save(KEY.users, [...all, u]);
    return issue(u);
  },
  async login({ email, password }) {
    await wait(400);
    const norm = email.trim().toLowerCase();
    const hash = hex(await sha256(`${norm}:${password}`));
    const u = users().find((x) => x.email === norm && x.passwordHash === hash);
    if (!u) throw new ApiError("UNAUTHORIZED", "That email and password don't match an account.", 401);
    return issue(u);
  },
  async refresh() {
    const s = load<{ userId: string } | null>(KEY.session, null);
    const u = s && users().find((x) => x.id === s.userId);
    if (!u) throw new ApiError("UNAUTHORIZED", "No session.", 401);
    return issue(u);
  },
  async logout() {
    localStorage.removeItem(KEY.session);
    session.set(null);
  },
  async me() {
    const id = currentUserId();
    const u = users().find((x) => x.id === id);
    if (!u) throw new ApiError("UNAUTHORIZED", "Log in to continue.", 401);
    return publicUser(u);
  },
  async createAnalysis(file, signal) {
    const userId = currentUserId();
    const check = checkFile(file, await readHead(file), { maxBytes: config.maxUploadBytes });
    if (!check.ok) throw new ApiError("UNSUPPORTED_MEDIA", check.message, 415);
    const duration = await probeDuration(file);
    if (duration === null) throw new ApiError("AUDIO_UNREADABLE", "This file couldn't be decoded as audio. It may be damaged; try exporting it again.", 422);
    const durErr = checkDuration(duration, { minSec: config.minDurationSec, maxSec: config.maxDurationSec });
    if (durErr) throw new ApiError(duration < config.minDurationSec ? "AUDIO_TOO_SHORT" : "AUDIO_TOO_LONG", durErr, 422);

    const seed = await sha256(await file.slice(0, 1024 * 1024).arrayBuffer());
    const { segments, predictions } = simulate(seed, duration);
    await wait(Math.min(1200 + segments.length * 25, 4000), signal);

    const top = predictions[0]!;
    const a: StoredAnalysis = {
      id: crypto.randomUUID(), userId,
      originalFilename: file.name, fileSize: file.size, durationSec: Math.round(duration * 10) / 10,
      predictedGenre: top.genre, correctedGenre: null, topConfidence: top.confidence, playlistId: null,
      modelVersion: MOCK_MODEL_VERSION, status: "completed", errorCode: null, createdAt: new Date().toISOString(),
      predictions, segments,
    };
    save(KEY.analyses, [a, ...analyses()]);
    return strip(a);
  },
  async listAnalyses({ page, pageSize, genre, sort }) {
    const userId = currentUserId();
    await wait(150);
    let rows = analyses().filter((a) => a.userId === userId && (!genre || filedAs(a) === genre));
    rows = rows.sort((a, b) =>
      sort === "confidence:desc" ? (b.topConfidence ?? 0) - (a.topConfidence ?? 0)
      : sort === "createdAt:asc" ? a.createdAt.localeCompare(b.createdAt)
      : b.createdAt.localeCompare(a.createdAt));
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    return { items: rows.slice((page - 1) * pageSize, page * pageSize).map(summarize), meta: { page, pageSize, total, totalPages } };
  },
  async getAnalysis(id) {
    const userId = currentUserId();
    await wait(120);
    const a = analyses().find((x) => x.id === id && x.userId === userId);
    if (!a) throw new ApiError("NOT_FOUND", "This analysis doesn't exist, or it was deleted.", 404);
    return strip(a);
  },
  async deleteAnalysis(id) {
    const userId = currentUserId();
    await wait(200);
    const all = analyses();
    if (!all.some((x) => x.id === id && x.userId === userId)) throw new ApiError("NOT_FOUND", "This analysis doesn't exist, or it was deleted.", 404);
    save(KEY.analyses, all.filter((x) => x.id !== id));
  },
  async getStats(): Promise<AnalysisStats> {
    const userId = currentUserId();
    await wait(150);
    const mine = analyses().filter((a) => a.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const genreDistribution = GENRES.map((g) => ({ genre: g, count: mine.filter((a) => filedAs(a) === g).length }));
    const top = [...genreDistribution].sort((a, b) => b.count - a.count)[0];
    return {
      totalAnalyses: mine.length,
      topGenre: top && top.count > 0 ? top : null,
      genreDistribution,
      recent: mine.slice(0, 5).map(summarize),
    };
  },
  async correctGenre(id, genre) {
    const userId = currentUserId();
    const all = analyses();
    const a = all.find((x) => x.id === id && x.userId === userId);
    if (!a) throw new ApiError("NOT_FOUND", "This analysis doesn't exist, or it was deleted.", 404);
    a.correctedGenre = genre;
    save(KEY.analyses, all);
    return summarize(a);
  },
  async createPlaylist(name) {
    const p: StoredPlaylist = { id: crypto.randomUUID(), userId: currentUserId(), name: name.trim(), createdAt: new Date().toISOString() };
    save(KEY.playlists, [p, ...playlists()]);
    return toPlaylist(p);
  },
  async listPlaylists({ page, pageSize }) {
    const userId = currentUserId();
    const rows = playlists().filter((p) => p.userId === userId);
    return {
      items: rows.slice((page - 1) * pageSize, page * pageSize).map(toPlaylist),
      meta: { page, pageSize, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / pageSize)) },
    };
  },
  getPlaylist: async (id) => toPlaylist(ownPlaylist(id)),
  async addTrack(playlistId, file, path) {
    ownPlaylist(playlistId);
    const { id } = await mockClient.createAnalysis(file);
    const all = analyses();
    const a = all.find((x) => x.id === id)!;
    a.playlistId = playlistId;
    a.sourcePath = path;
    save(KEY.analyses, all);
    return toTrack(a);
  },
  async deletePlaylist(id) {
    ownPlaylist(id);
    save(KEY.playlists, playlists().filter((p) => p.id !== id));
    save(KEY.analyses, analyses().filter((a) => a.playlistId !== id));
  },
};

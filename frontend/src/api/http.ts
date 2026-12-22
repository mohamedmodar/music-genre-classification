import { config } from "@/lib/config";
import { ApiError } from "./errors";
import { session } from "./session";
import type { Analysis, AnalysisListQuery, AnalysisStats, AnalysisSummary, ApiClient, AuthPayload, Paginated, Playlist, PlaylistSummary, PlaylistTrack, User } from "./types";

interface Envelope<T> {
  data: T;
  meta?: Paginated<unknown>["meta"];
}

type Opts = { method?: string; body?: BodyInit | object; signal?: AbortSignal; auth?: boolean; retry?: boolean };

let refreshing: Promise<AuthPayload> | null = null;

async function request<T>(path: string, opts: Opts = {}): Promise<Envelope<T>> {
  const { method = "GET", body, signal, auth = true, retry = true } = opts;
  const headers: Record<string, string> = { Accept: "application/json" };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  if (auth && session.token) headers.Authorization = `Bearer ${session.token}`;

  let res: Response;
  try {
    res = await fetch(`${config.apiBase}${path}`, { method, headers, body: payload, signal, credentials: "include" });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError("NETWORK_ERROR", "Can't reach TuneTag. Check your connection and try again.");
  }

  if (res.status === 401 && auth && retry) {
    try {
      await refreshOnce();
    } catch {
      session.expire();
      throw new ApiError("UNAUTHORIZED", "Your session has ended. Log in again.", 401);
    }
    return request<T>(path, { ...opts, retry: false });
  }

  if (res.status === 204) return { data: undefined as T };

  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error;
    throw new ApiError(err?.code ?? "INTERNAL_ERROR", err?.message ?? `Request failed (${res.status}).`, res.status, err?.details);
  }
  return json as Envelope<T>;
}

function refreshOnce(): Promise<AuthPayload> {
  refreshing ??= request<AuthPayload>("/auth/refresh", { method: "POST", auth: false })
    .then(({ data }) => {
      session.set(data.accessToken);
      return data;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const withToken = async (p: Promise<Envelope<AuthPayload>>) => {
  const { data } = await p;
  session.set(data.accessToken);
  return data;
};

export const httpClient: ApiClient = {
  register: (c) => withToken(request("/auth/register", { method: "POST", body: c, auth: false })),
  login: (c) => withToken(request("/auth/login", { method: "POST", body: c, auth: false })),
  refresh: () => refreshOnce(),
  async logout() {
    try {
      await request("/auth/logout", { method: "POST", retry: false });
    } finally {
      session.set(null);
    }
  },
  me: async () => (await request<{ user: User }>("/auth/me")).data.user,
  async createAnalysis(file, signal) {
    const form = new FormData();
    form.append("file", file);
    return (await request<Analysis>("/analyses", { method: "POST", body: form, signal })).data;
  },
  async listAnalyses(q: AnalysisListQuery) {
    const params = new URLSearchParams({ page: String(q.page), pageSize: String(q.pageSize), sort: q.sort });
    if (q.genre) params.set("genre", q.genre);
    const res = await request<AnalysisSummary[]>(`/analyses?${params}`);
    return { items: res.data, meta: res.meta! };
  },
  getAnalysis: async (id) => (await request<Analysis>(`/analyses/${encodeURIComponent(id)}`)).data,
  deleteAnalysis: async (id) => void (await request(`/analyses/${encodeURIComponent(id)}`, { method: "DELETE" })),
  getStats: async () => (await request<AnalysisStats>("/analyses/stats")).data,
  correctGenre: async (id, correctedGenre) =>
    (await request<AnalysisSummary>(`/analyses/${encodeURIComponent(id)}`, { method: "PATCH", body: { correctedGenre } })).data,
  createPlaylist: async (name) => (await request<PlaylistSummary>("/playlists", { method: "POST", body: { name } })).data,
  async listPlaylists({ page, pageSize }) {
    const res = await request<PlaylistSummary[]>(`/playlists?page=${page}&pageSize=${pageSize}`);
    return { items: res.data, meta: res.meta! };
  },
  getPlaylist: async (id) => (await request<Playlist>(`/playlists/${encodeURIComponent(id)}`)).data,
  async addTrack(playlistId, file, path) {
    const form = new FormData();
    form.append("path", path);
    form.append("file", file);
    return (await request<PlaylistTrack>(`/playlists/${encodeURIComponent(playlistId)}/tracks`, { method: "POST", body: form })).data;
  },
  deletePlaylist: async (id) => void (await request(`/playlists/${encodeURIComponent(id)}`, { method: "DELETE" })),
};

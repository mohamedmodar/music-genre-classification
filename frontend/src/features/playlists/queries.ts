import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api } from "@/api";
import { analysisKeys } from "@/features/analyses/queries";
import type { Genre } from "@/lib/genres";
import type { PickedTrack } from "./pickFiles";
import { clearUploads, startUploads, useUploads } from "./uploads";

const POLL_MS = 1500;

export const playlistKeys = {
  all: ["playlists"] as const,
  list: (page: number) => ["playlists", "list", page] as const,
  detail: (id: string) => ["playlists", "detail", id] as const,
};

const isWorking = (c?: { queued: number; processing: number }) => Boolean(c && c.queued + c.processing > 0);

export const usePlaylists = (page: number) =>
  useQuery({
    queryKey: playlistKeys.list(page),
    queryFn: () => api.listPlaylists({ page, pageSize: 10 }),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.items.some((p) => isWorking(p.counts)) ? POLL_MS * 2 : false),
  });

/** Refreshes itself while tracks are being uploaded or sorted. */
export function usePlaylist(id: string) {
  const qc = useQueryClient();
  const uploading = useUploads(id)?.active ?? false;
  const query = useQuery({
    queryKey: playlistKeys.detail(id),
    queryFn: () => api.getPlaylist(id),
    refetchInterval: (q) => (uploading || isWorking(q.state.data?.counts) ? POLL_MS : false),
  });

  // The last upload can finish between two polls, so look once more when uploading stops.
  const working = uploading || isWorking(query.data?.counts);
  const wasWorking = useRef(false);
  const wasUploading = useRef(false);
  useEffect(() => {
    if (wasUploading.current && !uploading) void qc.invalidateQueries({ queryKey: playlistKeys.detail(id) });
    if (wasWorking.current && !working) {
      // History and dashboard numbers include these tracks.
      void qc.invalidateQueries({ queryKey: analysisKeys.all });
      void qc.invalidateQueries({ queryKey: ["playlists", "list"] });
    }
    wasUploading.current = uploading;
    wasWorking.current = working;
  }, [uploading, working, id, qc]);

  return { ...query, working };
}

/** Creates the playlist, then starts uploading in the background. Resolves as soon as the playlist exists. */
export function useCreatePlaylist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name }: { name: string; tracks: PickedTrack[] }) => api.createPlaylist(name),
    onSuccess: (p, { tracks }) => {
      void qc.invalidateQueries({ queryKey: ["playlists", "list"] });
      uploadTracks(p.id, tracks);
    },
  });
}

export const uploadTracks = (playlistId: string, tracks: PickedTrack[]) =>
  void startUploads(playlistId, tracks, (t) => api.addTrack(playlistId, t.file, t.path));

export function useDeletePlaylist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deletePlaylist(id),
    onSuccess: (_d, id) => {
      clearUploads(id);
      qc.removeQueries({ queryKey: playlistKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: ["playlists", "list"] });
      void qc.invalidateQueries({ queryKey: analysisKeys.all });
    },
  });
}

export function useCorrectGenre() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, genre }: { id: string; genre: Genre | null }) => api.correctGenre(id, genre),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: playlistKeys.all }),
        qc.invalidateQueries({ queryKey: analysisKeys.all }),
      ]),
  });
}

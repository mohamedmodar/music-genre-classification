// Uploads live outside React so they keep going while the user moves between pages.
import { useSyncExternalStore } from "react";
import { errorMessage } from "@/api";
import type { PickedTrack } from "./pickFiles";

const PARALLEL = 3;

export interface UploadState {
  total: number;
  finished: number;
  failed: { track: PickedTrack; message: string }[];
  active: boolean;
}

type Send = (track: PickedTrack) => Promise<unknown>;

const states = new Map<string, UploadState>();
const listeners = new Set<() => void>();

function set(id: string, state: UploadState | undefined) {
  if (state) states.set(id, state);
  else states.delete(id);
  listeners.forEach((l) => l());
}

const anyActive = () => [...states.values()].some((s) => s.active);

/** Closing the tab would lose files that haven't been sent yet. */
function warn(e: BeforeUnloadEvent) {
  if (anyActive()) e.preventDefault();
}

/** Sends the tracks a few at a time. One failed upload doesn't stop the others. */
export async function startUploads(playlistId: string, tracks: PickedTrack[], send: Send): Promise<void> {
  if (tracks.length === 0 || states.get(playlistId)?.active) return;
  if (typeof window !== "undefined") window.addEventListener("beforeunload", warn);
  set(playlistId, { total: tracks.length, finished: 0, failed: [], active: true });
  const queue = [...tracks];
  const lane = async () => {
    for (let track = queue.shift(); track; track = queue.shift()) {
      let failure: string | null = null;
      try {
        await send(track);
      } catch (e) {
        failure = errorMessage(e);
      }
      const s = states.get(playlistId);
      if (!s) return; // the playlist was deleted
      set(playlistId, { ...s, finished: s.finished + 1, failed: failure ? [...s.failed, { track, message: failure }] : s.failed });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, lane));
  const s = states.get(playlistId);
  if (s) set(playlistId, s.failed.length > 0 ? { ...s, active: false } : undefined);
  if (typeof window !== "undefined" && !anyActive()) window.removeEventListener("beforeunload", warn);
}

/** Stops sending what's left and forgets the state, e.g. when the playlist is deleted. */
export const clearUploads = (playlistId: string) => set(playlistId, undefined);

export const getUploads = (playlistId: string) => states.get(playlistId);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useUploads = (playlistId: string) => useSyncExternalStore(subscribe, () => states.get(playlistId));

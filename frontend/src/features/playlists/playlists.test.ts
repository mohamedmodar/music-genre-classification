import { describe, expect, it, vi } from "vitest";
import type { PlaylistTrack } from "@/api";
import { safeFilename, sortTracks, toM3u } from "@/lib/tracks";
import { addPicked, type PickedTrack } from "./pickFiles";
import { clearUploads, getUploads, startUploads } from "./uploads";

const track = (over: Partial<PlaylistTrack>): PlaylistTrack => ({
  id: "1", originalFilename: "a.mp3", fileSize: 1, durationSec: 200.4, predictedGenre: "rock", correctedGenre: null, topConfidence: 0.6,
  modelVersion: "m", status: "completed", errorCode: null, createdAt: "", playlistId: "p", sourcePath: null, unsure: false, ...over,
});
const picked = (path: string, content: string): PickedTrack => ({ file: new File([content], path.split("/").pop()!), path });

describe("sortTracks", () => {
  it("groups by genre, fullest first, and the user's choice wins over the model's", () => {
    const s = sortTracks([
      track({ id: "1" }),
      track({ id: "2", predictedGenre: "jazz" }),
      track({ id: "3", correctedGenre: "jazz" }),
      track({ id: "4", unsure: true }),
      track({ id: "5", status: "failed" }),
      track({ id: "6", status: "queued" }),
    ]);
    expect(s.genres.map((g) => [g.genre, g.tracks.map((t) => t.id)])).toEqual([["jazz", ["2", "3"]], ["rock", ["1"]]]);
    expect([s.unsure, s.failed, s.waiting].map((l) => l.map((t) => t.id))).toEqual([["4"], ["5"], ["6"]]);
  });
});

describe("toM3u", () => {
  it("writes the path inside the user's folder, or the filename for loose songs", () => {
    expect(toM3u([track({ originalFilename: "أغنية.mp3", sourcePath: "Album/أغنية.mp3" }), track({ durationSec: null })])).toBe(
      "#EXTM3U\n#EXTINF:200,أغنية\nAlbum/أغنية.mp3\n#EXTINF:-1,a\na.mp3\n",
    );
  });
  it("makes download names safe", () => expect(safeFilename('AC/DC: "best"')).toBe("AC-DC- -best-"));
});

describe("addPicked", () => {
  const limits = { maxBytes: 100, maxTracks: 2 };
  it("skips non-audio and duplicates, explains oversized files, and stops at the limit", async () => {
    const r = await addPicked([picked("a.mp3", "ID3")], [
      picked("a.mp3", "ID3"),
      picked("cover.jpg", "JFIF"),
      picked("big.mp3", "ID3".padEnd(101)),
      picked("CD1/b.mp3", "ID3"),
      picked("CD2/b.mp3", "ID3"),
    ], limits);
    expect(r.tracks.map((t) => t.path)).toEqual(["a.mp3", "CD1/b.mp3"]);
    expect(r).toMatchObject({ skipped: 1, overLimit: 1, rejected: [{ name: "big.mp3" }] });
  });
});

describe("startUploads", () => {
  const files = Array.from({ length: 7 }, (_, i) => picked(`${i}.mp3`, "ID3"));
  it("sends at most three at a time and keeps going after a failure", async () => {
    let now = 0;
    let peak = 0;
    const send = vi.fn(async (t: PickedTrack) => {
      peak = Math.max(peak, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      if (t.path === "2.mp3") throw new Error("x");
    });
    await startUploads("p1", files, send);
    expect(send).toHaveBeenCalledTimes(7);
    expect(peak).toBe(3);
    expect(getUploads("p1")).toMatchObject({ active: false, finished: 7, failed: [{ track: { path: "2.mp3" } }] });
    await startUploads("p1", [files[2]!], async () => undefined); // retry
    expect(getUploads("p1")).toBeUndefined();
  });
  it("stops when the playlist is deleted", async () => {
    const send = vi.fn(async () => clearUploads("p2"));
    await startUploads("p2", files, send);
    expect(send.mock.calls.length).toBeLessThanOrEqual(3);
  });
});

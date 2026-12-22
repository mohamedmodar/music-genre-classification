import { describe, expect, it } from "vitest";
import { checkDuration, checkFile, sniffFormat } from "./uploadValidation";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

const MB = 1024 * 1024;

describe("sniffFormat", () => {
  it("recognises WAV only when both RIFF and WAVE are present", () => {
    expect(sniffFormat(bytes("RIFF", [0, 0, 0, 0], "WAVE"))).toBe("wav");
    expect(sniffFormat(bytes("RIFF", [0, 0, 0, 0], "AVI "))).toBeNull();
  });
  it("recognises FLAC, OGG and MP3 (ID3 and bare frame)", () => {
    expect(sniffFormat(bytes("fLaC"))).toBe("flac");
    expect(sniffFormat(bytes("OggS"))).toBe("ogg");
    expect(sniffFormat(bytes("ID3", [4]))).toBe("mp3");
    expect(sniffFormat(bytes([0xff, 0xfb, 0x90]))).toBe("mp3");
  });
  it("rejects files that are renamed but not audio", () => {
    expect(sniffFormat(bytes("%PDF-1.7"))).toBeNull();
    expect(sniffFormat(bytes([0x89], "PNG"))).toBeNull();
    expect(sniffFormat(new Uint8Array())).toBeNull();
  });
});

describe("checkFile", () => {
  const wav = bytes("RIFF", [0, 0, 0, 0], "WAVE");
  it("accepts a WAV under the limit regardless of its name", () => {
    expect(checkFile({ name: "song.txt", size: MB }, wav, { maxBytes: 20 * MB })).toEqual({ ok: true, format: "wav" });
  });
  it("rejects empty and oversized files with the limit in the message", () => {
    expect(checkFile({ name: "a.wav", size: 0 }, wav, { maxBytes: MB })).toMatchObject({ ok: false });
    const big = checkFile({ name: "a.wav", size: 21 * MB }, wav, { maxBytes: 20 * MB });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.message).toContain("20.0 MB");
  });
  it("rejects a .mp3 that is really a PDF", () => {
    expect(checkFile({ name: "a.mp3", size: 100 }, bytes("%PDF"), { maxBytes: MB }).ok).toBe(false);
  });
});

describe("checkDuration", () => {
  const limits = { minSec: 3, maxSec: 600 };
  it("passes clips inside the range", () => expect(checkDuration(30, limits)).toBeNull());
  it("rejects clips shorter than one slice", () => expect(checkDuration(2.5, limits)).toMatch(/under 3 seconds/));
  it("rejects clips over the limit", () => expect(checkDuration(601, limits)).toMatch(/10:00/));
});

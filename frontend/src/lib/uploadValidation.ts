// Client-side upload checks. These exist for fast feedback only — the backend
// repeats every check and is the authority.
import { formatBytes, formatDuration } from "./format";

export type AudioFormat = "wav" | "mp3" | "ogg" | "flac";

export const SUPPORTED_FORMATS: { format: AudioFormat; ext: string; label: string }[] = [
  { format: "wav", ext: ".wav", label: "WAV" },
  { format: "mp3", ext: ".mp3", label: "MP3" },
  { format: "flac", ext: ".flac", label: "FLAC" },
  { format: "ogg", ext: ".ogg", label: "OGG" },
];

export const ACCEPT_ATTR = SUPPORTED_FORMATS.map((f) => f.ext).join(",");

/** Identifies the container from the first bytes of the file, ignoring name and MIME type. */
export function sniffFormat(head: Uint8Array): AudioFormat | null {
  const ascii = (start: number, len: number) => String.fromCharCode(...head.subarray(start, start + len));
  if (head.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") return "wav";
  if (head.length >= 4 && ascii(0, 4) === "fLaC") return "flac";
  if (head.length >= 4 && ascii(0, 4) === "OggS") return "ogg";
  if (head.length >= 3 && ascii(0, 3) === "ID3") return "mp3";
  // Bare MPEG audio frame: 11 sync bits set, layer III.
  if (head.length >= 2 && head[0] === 0xff && ((head[1] ?? 0) & 0xe6) === 0xe2) return "mp3";
  return null;
}

export type UploadCheck =
  | { ok: true; format: AudioFormat }
  | { ok: false; message: string };

export function checkFile(
  file: { name: string; size: number },
  head: Uint8Array,
  limits: { maxBytes: number },
): UploadCheck {
  if (file.size === 0) return { ok: false, message: "This file is empty. Choose a file that contains audio." };
  if (file.size > limits.maxBytes) {
    return {
      ok: false,
      message: `This file is ${formatBytes(file.size)}. The limit is ${formatBytes(limits.maxBytes)}; trim the clip or export it at a lower bitrate.`,
    };
  }
  const format = sniffFormat(head);
  if (!format) {
    const list = SUPPORTED_FORMATS.map((f) => f.label).join(", ");
    return { ok: false, message: `This doesn't look like a supported audio file. Use ${list}.` };
  }
  return { ok: true, format };
}

export function checkDuration(sec: number, limits: { minSec: number; maxSec: number }): string | null {
  if (sec < limits.minSec) return `This clip is under ${limits.minSec} seconds. TuneTag needs at least one ${limits.minSec}-second slice.`;
  if (sec > limits.maxSec) return `This clip is ${formatDuration(sec)} long. The limit is ${formatDuration(limits.maxSec)}.`;
  return null;
}

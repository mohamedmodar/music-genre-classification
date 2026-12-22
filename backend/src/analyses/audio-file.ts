import { basename } from "node:path";
import { HttpStatus } from "@nestjs/common";
import { AppError } from "../common/app-error";

/** Container type from the first bytes; names and MIME types are not trusted. */
export function sniffAudioFormat(head: Buffer): "wav" | "flac" | "ogg" | "mp3" | null {
  if (head.length >= 12 && head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WAVE") return "wav";
  if (head.toString("ascii", 0, 4) === "fLaC") return "flac";
  if (head.toString("ascii", 0, 4) === "OggS") return "ogg";
  if (head.toString("ascii", 0, 3) === "ID3") return "mp3";
  if (head.length >= 2 && head[0] === 0xff && ((head[1] ?? 0) & 0xe6) === 0xe2) return "mp3";
  return null;
}

/**
 * Display-only filename. Multer decodes names as latin1, so UTF-8 names (e.g. Arabic) are re-decoded.
 * Directory parts and control characters are removed. The name is never used as a path.
 */
export function cleanFilename(raw: string): string {
  let name = raw;
  const utf8 = Buffer.from(raw, "latin1").toString("utf8");
  if (!utf8.includes("�")) name = utf8;
  name = basename(name.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (name || "audio").slice(0, 255);
}

/** Cheap checks before any work is done: present, not empty, and audio by content. */
export function checkUpload(file: Express.Multer.File | undefined): { buffer: Buffer; size: number; filename: string } {
  if (!file) throw new AppError(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", "Attach the audio file in a form field named 'file'.");
  if (file.size === 0) throw new AppError(HttpStatus.BAD_REQUEST, "AUDIO_EMPTY", "The file is empty.");
  if (!sniffAudioFormat(file.buffer.subarray(0, 16))) {
    throw new AppError(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA", "This doesn't look like a supported audio file. Use WAV, MP3, FLAC or OGG.");
  }
  return { buffer: file.buffer, size: file.size, filename: cleanFilename(file.originalname) };
}

/**
 * Where the track sits in the user's own folder, written into exported playlists so players can find it.
 * Always relative, without "..", and never used to open anything on the server.
 */
export function cleanSourcePath(raw: string): string | null {
  const path = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .split(/[\\/]+/)
    .filter((p) => p !== "" && p !== "." && p !== ".." && !/^[a-z]:$/i.test(p))
    .join("/");
  return path && path.length <= 1024 ? path : null;
}

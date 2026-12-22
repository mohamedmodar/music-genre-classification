import { readHead } from "@/lib/audio";
import { checkFile, sniffFormat } from "@/lib/uploadValidation";

export interface PickedTrack {
  file: File;
  /** Path inside the picked folder, e.g. "Album/song.mp3"; just the filename for loose files. */
  path: string;
}

export interface PickResult {
  tracks: PickedTrack[];
  /** Audio files that can't be used, with the reason. */
  rejected: { name: string; message: string }[];
  /** Files that aren't supported audio at all, such as cover art. Counted, not listed. */
  skipped: number;
  /** Usable tracks left out because the playlist is full. */
  overLimit: number;
}

const key = (t: PickedTrack) => `${t.path}\n${t.file.size}`;

/** Adds newly picked files to the ones already chosen, dropping duplicates and unusable files. */
export async function addPicked(
  current: PickedTrack[],
  incoming: PickedTrack[],
  limits: { maxBytes: number; maxTracks: number },
): Promise<PickResult> {
  const seen = new Set(current.map(key));
  const tracks = [...current];
  const result: PickResult = { tracks, rejected: [], skipped: 0, overLimit: 0 };
  for (const t of incoming) {
    if (seen.has(key(t))) continue;
    seen.add(key(t));
    const head = await readHead(t.file);
    if (t.file.size > 0 && !sniffFormat(head)) {
      result.skipped++;
      continue;
    }
    const check = checkFile(t.file, head, limits);
    if (!check.ok) result.rejected.push({ name: t.file.name, message: check.message });
    else if (tracks.length >= limits.maxTracks) result.overLimit++;
    else tracks.push(t);
  }
  return result;
}

/** From an <input>. A folder input reports "Folder/Album/song.mp3"; the picked folder itself is left out. */
export function fromInput(files: FileList): PickedTrack[] {
  return [...files].map((file) => ({ file, path: file.webkitRelativePath.split("/").slice(1).join("/") || file.name }));
}

/** From a drop, which may contain files, folders or both. Call synchronously inside the drop handler. */
export function fromDrop(data: DataTransfer): Promise<PickedTrack[]> {
  const entries = [...data.items].map((i) => i.webkitGetAsEntry()).filter((e): e is FileSystemEntry => e !== null);
  return Promise.all(entries.map((e) => walk(e, e.isDirectory ? null : ""))).then((lists) => lists.flat());
}

/** `prefix` is null for the dropped folder itself, whose name isn't part of the path. */
async function walk(entry: FileSystemEntry, prefix: string | null): Promise<PickedTrack[]> {
  const path = prefix === null ? "" : `${prefix}${entry.name}`;
  if (entry.isFile) {
    const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no));
    return [{ file, path }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  // readEntries returns at most 100 at a time; an empty batch means the end.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
    if (batch.length === 0) break;
    children.push(...batch);
  }
  const lists = await Promise.all(children.map((c) => walk(c, path ? `${path}/` : "")));
  return lists.flat();
}

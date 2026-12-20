import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../config/config";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Audio waiting for the background worker. Files are named by analysis id only (never by anything
 * the user sent) and are deleted as soon as the track is classified, fails or is deleted.
 */
@Injectable()
export class PendingAudioStore {
  private readonly dir: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.dir = resolve(config.UPLOAD_DIR);
  }

  private path(analysisId: string): string {
    if (!UUID.test(analysisId)) throw new Error("not an analysis id");
    return join(this.dir, analysisId);
  }

  async write(analysisId: string, data: Buffer): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(analysisId), data, { flag: "wx", mode: 0o600 });
  }

  async read(analysisId: string): Promise<Buffer> {
    return readFile(this.path(analysisId));
  }

  async remove(...analysisIds: string[]): Promise<void> {
    await Promise.all(analysisIds.map((id) => rm(this.path(id), { force: true })));
  }

  /** Analysis ids whose audio was stored before `cutoff`. Files that aren't ours are ignored. */
  async olderThan(cutoff: Date): Promise<string[]> {
    const names = (await readdir(this.dir).catch(() => [] as string[])).filter((n) => UUID.test(n));
    const old = await Promise.all(names.map(async (n) => {
      const info = await stat(this.path(n)).catch(() => null);
      return info?.isFile() && info.mtime < cutoff ? n : null;
    }));
    return old.filter((n): n is string => n !== null);
  }
}

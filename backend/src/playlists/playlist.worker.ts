import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { AnalysisStatus, type Prisma } from "@prisma/client";
import { STORE_TX_OPTIONS, storeResult } from "../analyses/analysis-result";
import { AppError } from "../common/app-error";
import { APP_CONFIG, type AppConfig } from "../config/config";
import { MlClient } from "../ml/ml.client";
import { PrismaService } from "../prisma/prisma.service";
import { PendingAudioStore } from "../storage/pending-audio.store";

interface Job {
  id: string;
  originalFilename: string;
  lockedAt: Date;
  attempts: number;
}

const POLL_MS = 2_000;
/** Waits before attempts 2-5 when the ML service is unreachable: about 3.5 minutes in total. */
const RETRY_DELAYS_SEC = [5, 15, 45, 135];
const MAX_ATTEMPTS = RETRY_DELAYS_SEC.length + 1;
const ORPHAN_AGE_MS = 60 * 60_000;

/**
 * Classifies queued playlist tracks in the background. The queue is the Analysis table itself:
 * FOR UPDATE SKIP LOCKED hands each row to one worker, so several API instances can share it
 * (they must also share UPLOAD_DIR). A claim expires, so tracks survive a crash or restart.
 */
@Injectable()
export class PlaylistWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(PlaylistWorker.name);
  private readonly leaseSec: number;
  private stopping = false;
  private loops: Promise<void>[] = [];
  private readonly sleepers = new Set<() => void>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ml: MlClient,
    private readonly store: PendingAudioStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    // Longer than one attempt can take, so a slow track isn't picked up twice.
    this.leaseSec = Math.ceil(config.ML_TIMEOUT_MS / 1000) + 60;
  }

  async onApplicationBootstrap() {
    if (!this.config.WORKER_ENABLED) return;
    await this.removeOrphans().catch((e: Error) => this.log.warn(`Orphan clean-up failed: ${e.message}`));
    this.loops = Array.from({ length: this.config.WORKER_CONCURRENCY }, () => this.loop());
  }

  /** Lets the tracks being classified finish before the database connection closes. */
  async onModuleDestroy() {
    this.stopping = true;
    this.wake();
    await Promise.all(this.loops);
  }

  /** Call after queueing a track, so it starts without waiting for the next poll. */
  wake() {
    for (const resume of [...this.sleepers]) resume();
  }

  /** Processes one due track. Returns false when nothing is due. */
  async runOnce(): Promise<boolean> {
    const job = await this.claim();
    if (!job) return false;
    await this.process(job);
    return true;
  }

  private async loop() {
    while (!this.stopping) {
      let worked = false;
      try {
        worked = await this.runOnce();
      } catch (e) {
        // For example the database is restarting. The claim expires and the track is retried.
        this.log.error(`Worker error: ${(e as Error).message}`);
      }
      if (!worked && !this.stopping) await this.sleep(POLL_MS);
    }
  }

  private sleep(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.sleepers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.sleepers.add(done);
    });
  }

  /** Columns hold UTC without a zone, so "now" is converted explicitly rather than trusting the session time zone. */
  private async claim(): Promise<Job | null> {
    const rows = await this.prisma.$queryRaw<Job[]>`
      UPDATE "Analysis"
      SET status = 'PROCESSING', "lockedAt" = now() AT TIME ZONE 'UTC', attempts = attempts + 1
      WHERE id = (
        SELECT id FROM "Analysis"
        WHERE (status = 'QUEUED' AND "nextAttemptAt" <= now() AT TIME ZONE 'UTC')
           OR (status = 'PROCESSING' AND "lockedAt" < (now() AT TIME ZONE 'UTC') - make_interval(secs => ${this.leaseSec}::int))
        ORDER BY "createdAt"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, "originalFilename", "lockedAt", attempts`;
    return rows[0] ?? null;
  }

  private async process(job: Job): Promise<void> {
    // A track that keeps killing the process must not be retried forever.
    if (job.attempts > MAX_ATTEMPTS) return this.fail(job, "INTERNAL_ERROR");
    try {
      const audio = await this.store.read(job.id);
      const result = await this.ml.predict(audio, job.originalFilename, { excerptSec: this.config.PLAYLIST_EXCERPT_SEC });
      const stored = await this.prisma.$transaction(async (tx) => {
        if (!(await this.stillOurs(tx, job))) return false;
        await storeResult(tx, job.id, result);
        return true;
      }, STORE_TX_OPTIONS);
      if (stored) await this.store.remove(job.id);
    } catch (e) {
      const code = e instanceof AppError ? e.code : "INTERNAL_ERROR";
      const delay = code === "ML_UNAVAILABLE" ? RETRY_DELAYS_SEC[job.attempts - 1] : undefined;
      if (delay !== undefined) {
        await this.prisma.analysis.updateMany({
          where: this.claimOf(job),
          data: { status: AnalysisStatus.QUEUED, lockedAt: null, nextAttemptAt: new Date(Date.now() + delay * 1000) },
        });
        return;
      }
      if (!(e instanceof AppError)) this.log.error(`Track ${job.id} failed: ${(e as Error).message}`);
      await this.fail(job, code);
      await this.removeAudioIfDone(job.id);
    }
  }

  /**
   * Prisma can report a failed commit that Postgres actually made, which leaves the track COMPLETED while
   * fail() finds nothing to update. Audio of a finished or deleted track is never needed again.
   */
  private async removeAudioIfDone(id: string): Promise<void> {
    const row = await this.prisma.analysis.findUnique({ where: { id }, select: { status: true } });
    if (!row || row.status === AnalysisStatus.COMPLETED || row.status === AnalysisStatus.FAILED) await this.store.remove(id);
  }

  /** Matches only while this worker holds the track: not after it was deleted, or after the claim expired and moved on. */
  private claimOf(job: Job) {
    return { id: job.id, status: AnalysisStatus.PROCESSING, lockedAt: job.lockedAt };
  }

  private async stillOurs(tx: Prisma.TransactionClient, job: Job): Promise<boolean> {
    const { count } = await tx.analysis.updateMany({ where: this.claimOf(job), data: { errorCode: null } });
    return count === 1;
  }

  private async fail(job: Job, errorCode: string): Promise<void> {
    const { count } = await this.prisma.analysis.updateMany({
      where: this.claimOf(job),
      data: { status: AnalysisStatus.FAILED, errorCode, lockedAt: null },
    });
    if (count === 1) await this.store.remove(job.id);
  }

  /** Removes audio left behind by a crash between storing a file and recording or deleting its track. */
  async removeOrphans(olderThan = new Date(Date.now() - ORPHAN_AGE_MS)): Promise<void> {
    const ids = await this.store.olderThan(olderThan);
    if (ids.length === 0) return;
    const waiting = await this.prisma.analysis.findMany({
      where: { id: { in: ids }, status: { in: [AnalysisStatus.QUEUED, AnalysisStatus.PROCESSING] } },
      select: { id: true },
    });
    const keep = new Set(waiting.map((a) => a.id));
    await this.store.remove(...ids.filter((id) => !keep.has(id)));
  }
}

import { hostname } from 'node:os';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { BackgroundJobStatus } from '../../generated/prisma/enums.js';

/**
 * Database-backed job queue, scheduler and transactional outbox (table `background_jobs`).
 *
 * Reliability model:
 *  - A job is ENQUEUED in the same transaction as the business change that needs it (pass the transaction client), so a
 *    committed change always has its follow-up recorded and a rolled-back change never leaves an orphan job.
 *  - `dedupe_key` is unique and enqueueing is an upsert that never updates: a duplicate webhook, a retried request or two
 *    concurrent transactions cannot schedule the same logical work twice, and an existing deadline is never moved.
 *  - Workers CLAIM a due job with a compare-and-swap on (status, attempts, run_at) and a lease (`locked_until`). Only one claim can
 *    succeed; a worker that crashes leaves an expired lease that another worker reclaims (the job runs again, so handlers are
 *    idempotent and re-check the current business state). Every claim writes a UNIQUE claim token to `locked_by`
 *    (`<worker>#<uuid>`), and every completion / failure / reschedule is fenced by that token: a stale attempt whose lease
 *    expired can never overwrite the attempt that reclaimed the job, even under the same worker id. The lease starts at the
 *    actual claim time. Business side effects are protected by the handlers' own compare-and-swap guards (e.g. a shipment
 *    creation in PROCESSING / UNKNOWN is never repeated); external delivery is at-least-once with idempotency, never exactly-once.
 *  - JOBS_PAUSED=true (or the `paused` option) pauses EVERY execution path (polling, immediate kicks, direct runs, admin retries)
 *    without losing work: enqueueing still records the job and an admin retry still re-queues it; nothing runs until resumed.
 *  - Thrown errors are retried with exponential backoff until `max_attempts`, then the job is DEAD (dead-letter: visible to
 *    administrators, retried only by an explicit admin action). `NonRetryableJobError` goes to DEAD at once.
 *  - In-process timers only TRIGGER processing (immediate `kick` after commit, periodic `runDue` polling); they hold no state.
 *    A restart loses nothing: due rows are picked up by the next poll.
 */

export type JobDb = PrismaClient | Prisma.TransactionClient;

export const JobType = {
  /** Outbox of order status notifications (the in-request notification is the fast path; this guarantees recovery). */
  ORDER_NOTIFICATION: 'ORDER_NOTIFICATION',
  /** FCM delivery of one stored notification, with retries of transient provider failures. */
  PUSH_DELIVERY: 'PUSH_DELIVERY',
  /** INBUCO approved the invoice of an order that was still PENDING locally: move it to PREPARING once it is CONFIRMED. */
  ORDER_AUTO_PREPARE: 'ORDER_AUTO_PREPARE',
  /** Create the Logestechs package of a PREPARING delivery order (never inside a database transaction). */
  SHIPMENT_CREATE: 'SHIPMENT_CREATE',
  /** Process one persisted Logestechs webhook delivery (resolve the shipment, read the authoritative status). */
  LOGESTECHS_WEBHOOK: 'LOGESTECHS_WEBHOOK',
  /** Complete a delivered order 24 hours after the verified delivery unless the customer confirmed earlier. */
  ORDER_AUTO_COMPLETE: 'ORDER_AUTO_COMPLETE',
  /** Remind a customer who asked for it of their morning or evening routine; reschedules itself for the next day. */
  ROUTINE_REMINDER: 'ROUTINE_REMINDER',
  /** Popularity, products bought together, section totals and the sales counter; one row that reschedules itself. */
  RECOMMENDATION_REFRESH: 'RECOMMENDATION_REFRESH',
} as const;
export type JobType = (typeof JobType)[keyof typeof JobType];

export interface JobRecord {
  id: string;
  type: string;
  dedupeKey: string;
  payload: Prisma.JsonValue;
  status: BackgroundJobStatus;
  runAt: Date;
  attempts: number;
  maxAttempts: number;
  lockedBy: string | null;
  lockedUntil: Date | null;
  lastError: string | null;
  result: Prisma.JsonValue | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt?: Date;
}

export interface JobContext {
  now: Date;
  queue: JobQueue;
  /** The unique token of this claim (stored in `locked_by`). */
  claimToken: string;
  /** true while this attempt still owns the job (its lease was not reclaimed). Check it before long or irreversible work. */
  ownsClaim(): Promise<boolean>;
  /**
   * For work that takes longer than one lease: call it between steps. Starts the lease again, or throws `ClaimLostError` when
   * another worker has taken the job over.
   */
  renewClaim(): Promise<void>;
  /**
   * First statement of a transaction that stores results: throws when the job was taken over, and otherwise keeps it from
   * being taken over until the transaction ends. A slow attempt can so never overwrite what a newer one has stored.
   */
  holdClaim(tx: Prisma.TransactionClient): Promise<void>;
}

/** Another worker runs this job now. Whatever this attempt still does is discarded. */
export class ClaimLostError extends Error {
  constructor() {
    super('The job was taken over by another worker');
    this.name = 'ClaimLostError';
  }
}

/** What a handler may return; returning nothing means DONE. Throwing means "retry with backoff". */
export type JobOutcome =
  | { kind: 'done'; result?: Prisma.InputJsonValue }
  /** Not a failure: run again at `runAt` (e.g. waiting for another step). Does not consume a retry once `free` is true. */
  | {
      kind: 'reschedule'; runAt: Date; note?: string; free?: boolean; result?: Prisma.InputJsonValue;
      /** For work that repeats: this run is finished and `runAt` is the next one, which starts with all its attempts. */
      repeats?: boolean;
    };

export type JobHandler = (job: JobRecord, context: JobContext) => Promise<JobOutcome | void>;

/** A failure that retrying cannot fix (invalid data, a provider rejection that needs a human). The job goes to DEAD at once. */
export class NonRetryableJobError extends Error {
  constructor(message: string, readonly details?: Record<string, unknown>) {
    super(message);
    this.name = 'NonRetryableJobError';
  }
}

export interface EnqueueOptions {
  runAt?: Date;
  maxAttempts?: number;
}

export interface JobQueueOptions {
  workerId?: string;
  /** How long a claim is valid before another worker may reclaim it. */
  leaseMs?: number;
  /** First retry delay; doubles per attempt up to `maxBackoffMs`. */
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  now?: () => Date;
  /** Global pause (default: JOBS_PAUSED=true, read on every execution). */
  paused?: () => boolean;
}

/** JOBS_PAUSED=true pauses every job execution in this process (test / rollback switch); enqueueing continues. */
export function jobsPausedFromEnv(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.JOBS_PAUSED?.trim().toLowerCase() === 'true';
}

const sanitize = (error: unknown): string => {
  const text = error instanceof AppError || error instanceof Error ? error.message : 'Unexpected job failure';
  return text.replace(/\s+/g, ' ').trim().slice(0, 900) || 'Unexpected job failure';
};

export class JobQueue {
  private readonly handlers = new Map<string, JobHandler>();
  private readonly inFlight = new Set<Promise<unknown>>();
  readonly workerId: string;
  private readonly leaseMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly clock: () => Date;
  private readonly isPaused: () => boolean;

  constructor(private readonly db: PrismaClient, options: JobQueueOptions = {}) {
    this.workerId = (options.workerId ?? `${hostname()}:${process.pid}`).slice(0, 27);
    this.isPaused = options.paused ?? (() => jobsPausedFromEnv());
    this.leaseMs = options.leaseMs ?? 5 * 60_000;
    this.baseBackoffMs = options.baseBackoffMs ?? 30_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60 * 60_000;
    this.clock = options.now ?? (() => new Date());
  }

  register(type: string, handler: JobHandler): void {
    this.handlers.set(type, handler);
  }

  /**
   * Idempotent enqueue. With a transaction client the job commits or rolls back with the business change. An existing job
   * with the same `dedupeKey` is left untouched (whatever its state), so its schedule is never moved by a duplicate.
   */
  async enqueue(type: string, dedupeKey: string, payload: Prisma.InputJsonValue, options: EnqueueOptions = {}, db: JobDb = this.db): Promise<{ id: string; created: boolean }> {
    const id = generateUuidV7();
    const row = await db.backgroundJob.upsert({
      where: { dedupeKey },
      create: {
        id, type, dedupeKey, payload, status: BackgroundJobStatus.PENDING, runAt: options.runAt ?? this.clock(),
        attempts: 0, maxAttempts: options.maxAttempts ?? 8,
      },
      update: {},
      select: { id: true },
    });
    return { id: row.id, created: row.id === id };
  }

  /** Processes up to `limit` due jobs (polling fallback). Each job is claimed individually; a failing job never stops the batch. */
  get paused(): boolean {
    return this.isPaused();
  }

  async runDue(limit = 20, now: Date = this.clock()): Promise<{ processed: number; succeeded: number; failed: number }> {
    if (this.isPaused()) return { processed: 0, succeeded: 0, failed: 0 };
    const types = [...this.handlers.keys()];
    if (types.length === 0) return { processed: 0, succeeded: 0, failed: 0 };
    const due = (await this.db.backgroundJob.findMany({
      where: {
        // Only types this process can run: unknown types (e.g. from another deployment version) never starve the others.
        type: { in: types },
        OR: [
          { status: BackgroundJobStatus.PENDING, runAt: { lte: now } },
          // Expired lease: the worker that claimed it is gone.
          { status: BackgroundJobStatus.PROCESSING, lockedUntil: { lt: now } },
        ],
      },
      orderBy: { runAt: 'asc' },
      take: limit,
    })) as JobRecord[];
    let succeeded = 0;
    let failed = 0;
    let processed = 0;
    for (const job of due) {
      const outcome = await this.process(job, now);
      if (outcome === 'skipped') continue;
      processed += 1;
      if (outcome === 'succeeded') succeeded += 1;
      else if (outcome === 'failed') failed += 1;
    }
    return { processed, succeeded, failed };
  }

  /** Runs one job now if it is due (used right after the enqueueing transaction committed). Never throws. */
  async runByDedupeKey(dedupeKey: string, now: Date = this.clock()): Promise<'succeeded' | 'failed' | 'rescheduled' | 'skipped'> {
    if (this.isPaused()) return 'skipped';
    try {
      const job = (await this.db.backgroundJob.findUnique({ where: { dedupeKey } })) as JobRecord | null;
      if (!job) return 'skipped';
      return await this.process(job, now);
    } catch (error) {
      logger.warn(`Job ${dedupeKey} could not be run immediately: ${sanitize(error)}`);
      return 'skipped';
    }
  }

  /** Fire-and-forget immediate processing after a commit; the poller is the safety net if this process dies. */
  kick(dedupeKey: string): void {
    const task = this.runByDedupeKey(dedupeKey);
    this.inFlight.add(task);
    void task.finally(() => this.inFlight.delete(task));
  }

  /** Resolves when every kicked job started so far has finished (tests, graceful shutdown). */
  async whenIdle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled([...this.inFlight]);
  }

  private isDue(job: JobRecord, now: Date): boolean {
    if (job.status === BackgroundJobStatus.PENDING) return job.runAt.getTime() <= now.getTime();
    if (job.status === BackgroundJobStatus.PROCESSING) return !!job.lockedUntil && job.lockedUntil.getTime() < now.getTime();
    return false;
  }

  private async process(job: JobRecord, batchNow: Date): Promise<'succeeded' | 'failed' | 'rescheduled' | 'skipped'> {
    if (this.isPaused()) return 'skipped';
    // The claim is evaluated at the actual claim time (a long batch must not reuse its start time for later jobs).
    const now = new Date(Math.max(batchNow.getTime(), this.clock().getTime()));
    if (!this.isDue(job, now)) return 'skipped';
    const handler = this.handlers.get(job.type);
    if (!handler) return 'skipped'; // another deployment version may own it; never dead-letter work we do not understand

    // Compare-and-swap claim: exactly one worker matches the (status, attempts, runAt) it read. `runAt` tells a job that is
    // still due from one that another worker has run and rescheduled in the meantime. The token is unique per claim.
    const token = `${this.workerId}#${generateUuidV7()}`;
    const claimed = await this.db.backgroundJob.updateMany({
      where: { id: job.id, status: job.status, attempts: job.attempts, runAt: job.runAt },
      data: {
        status: BackgroundJobStatus.PROCESSING, attempts: { increment: 1 }, lockedBy: token,
        lockedUntil: new Date(now.getTime() + this.leaseMs),
      },
    });
    if (claimed.count !== 1) return 'skipped';
    const attempt = job.attempts + 1;
    const current: JobRecord = { ...job, attempts: attempt, status: BackgroundJobStatus.PROCESSING, lockedBy: token };
    const ownsClaim = async () => (await this.db.backgroundJob.count({ where: { id: job.id, status: BackgroundJobStatus.PROCESSING, lockedBy: token } })) === 1;

    const renewClaim = async () => {
      const renewed = await this.db.backgroundJob.updateMany({
        where: { id: job.id, status: BackgroundJobStatus.PROCESSING, lockedBy: token }, data: { lockedUntil: new Date(this.clock().getTime() + this.leaseMs) },
      });
      if (renewed.count !== 1) throw new ClaimLostError();
    };
    const holdClaim = async (tx: Prisma.TransactionClient) => {
      const rows = await tx.$queryRaw<unknown[]>`SELECT id FROM background_jobs WHERE id = ${job.id} AND status = 'PROCESSING' AND locked_by = ${token} FOR SHARE`;
      if (rows.length === 0) throw new ClaimLostError();
    };

    let outcome: JobOutcome | void;
    try {
      outcome = await handler(current, { now, queue: this, claimToken: token, ownsClaim, renewClaim, holdClaim });
    } catch (error) {
      const dead = error instanceof NonRetryableJobError || attempt >= job.maxAttempts;
      const delay = Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** (attempt - 1));
      const fenced = await this.finish(job.id, token, dead
        ? { status: BackgroundJobStatus.DEAD, lastError: sanitize(error), completedAt: this.clock() }
        : { status: BackgroundJobStatus.PENDING, lastError: sanitize(error), runAt: new Date(now.getTime() + delay) });
      if (!fenced) return 'skipped';
      const level = dead ? 'error' : 'warn';
      logger[level](`Job ${job.type} ${job.id} ${dead ? 'moved to DEAD' : `failed (attempt ${attempt}/${job.maxAttempts}), retrying`}: ${sanitize(error)}`);
      return 'failed';
    }
    if (outcome?.kind === 'reschedule') {
      const fenced = await this.finish(job.id, token, {
        status: BackgroundJobStatus.PENDING, runAt: outcome.runAt, lastError: outcome.note?.slice(0, 900) ?? null,
        // A "free" reschedule (waiting for another step) gives the attempt back.
        ...(outcome.free && { attempts: job.attempts }),
        ...(outcome.repeats && { attempts: 0 }),
        ...(outcome.result !== undefined && { result: outcome.result }),
      });
      return fenced ? 'rescheduled' : 'skipped';
    }
    const fenced = await this.finish(job.id, token, {
      status: BackgroundJobStatus.SUCCEEDED, completedAt: this.clock(), lastError: null,
      ...(outcome?.kind === 'done' && outcome.result !== undefined && { result: outcome.result }),
    });
    if (!fenced) logger.warn(`Job ${job.type} ${job.id}: attempt ${attempt} finished after its lease was reclaimed; its result was discarded`);
    return fenced ? 'succeeded' : 'skipped';
  }

  /** Fenced by the unique claim token: a reclaimed job (expired lease) is never overwritten by the stale attempt. */
  private async finish(id: string, token: string, data: Prisma.BackgroundJobUncheckedUpdateManyInput): Promise<boolean> {
    const result = await this.db.backgroundJob.updateMany({
      where: { id, status: BackgroundJobStatus.PROCESSING, lockedBy: token },
      data: { ...data, lockedBy: null, lockedUntil: null },
    });
    return result.count === 1;
  }

  /** Marks a pending job CANCELLED (e.g. an automatic completion made moot by the customer's confirmation). */
  async cancel(dedupeKey: string, reason: string, db: JobDb = this.db): Promise<boolean> {
    const result = await db.backgroundJob.updateMany({
      where: { dedupeKey, status: BackgroundJobStatus.PENDING },
      data: { status: BackgroundJobStatus.CANCELLED, lastError: reason.slice(0, 900), completedAt: this.clock() },
    });
    return result.count === 1;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Administration
  // ---------------------------------------------------------------------------------------------------------------

  async list(filter: { status?: BackgroundJobStatus; type?: string; page: number; limit: number }) {
    const where: Prisma.BackgroundJobWhereInput = { ...(filter.status && { status: filter.status }), ...(filter.type && { type: filter.type }) };
    const [items, total] = await Promise.all([
      this.db.backgroundJob.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: (filter.page - 1) * filter.limit, take: filter.limit }),
      this.db.backgroundJob.count({ where }),
    ]);
    return { items, pagination: { page: filter.page, limit: filter.limit, total, totalPages: Math.ceil(total / filter.limit) } };
  }

  /**
   * Administrator retry of a DEAD (or CANCELLED) job: back to PENDING with a fresh retry budget. Handlers re-check the business
   * state, so a retry can never duplicate a provider call that is already recorded (e.g. shipment creation refuses an UNKNOWN
   * outcome until it is reconciled).
   *
   * `keepRunAt` is for jobs whose time means something, such as a reminder: they are due at once, and decide with the
   * original time whether it is too late.
   */
  async retry(id: string, { keepRunAt = false }: { keepRunAt?: boolean } = {}): Promise<JobRecord> {
    const job = (await this.db.backgroundJob.findUnique({ where: { id } })) as JobRecord | null;
    if (!job) throw AppError.notFound('Job not found');
    if (job.status !== BackgroundJobStatus.DEAD && job.status !== BackgroundJobStatus.CANCELLED) {
      throw AppError.conflict(`Only DEAD or CANCELLED jobs can be retried (current: ${job.status})`, { reason: 'JOB_NOT_RETRYABLE', status: job.status });
    }
    const updated = await this.db.backgroundJob.updateMany({
      where: { id, status: job.status, attempts: job.attempts },
      data: { status: BackgroundJobStatus.PENDING, attempts: 0, ...(!keepRunAt && { runAt: this.clock() }), completedAt: null, lockedBy: null, lockedUntil: null },
    });
    if (updated.count !== 1) throw AppError.conflict('The job changed while it was being retried; reload and try again');
    this.kick(job.dedupeKey);
    return (await this.db.backgroundJob.findUnique({ where: { id } })) as JobRecord;
  }
}

/** Periodic trigger for `runDue`. Holds no state: stopping or crashing it loses nothing. */
export class JobWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly queue: JobQueue, private readonly intervalMs: number) {}

  start(): void {
    if (this.timer || this.intervalMs <= 0) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.timer.unref();
    void this.tick();
  }

  async tick(): Promise<void> {
    if (this.running || this.queue.paused) return; // never overlap in one process; other processes are excluded by the claim
    this.running = true;
    try {
      let batch = await this.queue.runDue(25);
      // Drain bursts without waiting a full interval, bounded per tick.
      for (let i = 0; i < 8 && batch.processed === 25; i += 1) batch = await this.queue.runDue(25);
    } catch (error) {
      logger.warn(`Background job polling failed: ${sanitize(error)}`);
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/** JOB_WORKER_ENABLED (default true) and JOB_WORKER_POLL_SECONDS (default 15). */
export function jobWorkerConfigFromEnv(source: NodeJS.ProcessEnv = process.env): { enabled: boolean; intervalMs: number } {
  const enabled = source.JOB_WORKER_ENABLED?.trim().toLowerCase() !== 'false';
  const seconds = Number(source.JOB_WORKER_POLL_SECONDS ?? 15);
  return { enabled, intervalMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 15_000 };
}

import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '@/database/prisma.js';
import { ClaimLostError, JobQueue, NonRetryableJobError } from '@/modules/jobs/job-queue.js';

import { createInMemoryOrdersPrisma } from '../orders/orders.test-helpers.js';

const T0 = new Date('2026-12-26T10:00:00.000Z');
const plus = (ms: number) => new Date(T0.getTime() + ms);

function setup(workerId = 'w1') {
  const db = createInMemoryOrdersPrisma();
  const queue = new JobQueue(db as unknown as PrismaClient, { workerId, baseBackoffMs: 1000, maxBackoffMs: 8000, leaseMs: 60_000, now: () => T0 });
  return { db, queue };
}

describe('durable job queue (outbox / scheduler)', () => {
  it('enqueue is idempotent per dedupe key and never moves an existing schedule', async () => {
    const { db, queue } = setup();
    const first = await queue.enqueue('T', 'k1', { a: 1 }, { runAt: plus(5000) });
    const again = await queue.enqueue('T', 'k1', { a: 2 }, { runAt: plus(999_999) });
    expect(first.created).toBe(true);
    expect(again).toEqual({ id: first.id, created: false });
    expect(db.state.backgroundJobs).toHaveLength(1);
    expect(db.state.backgroundJobs[0]).toMatchObject({ payload: { a: 1 }, runAt: plus(5000) });
  });

  it('runs nothing before run_at, then exactly once', async () => {
    const { queue } = setup();
    const handler = vi.fn(async () => undefined);
    queue.register('T', handler);
    await queue.enqueue('T', 'k', {}, { runAt: plus(1000) });
    expect((await queue.runDue(10, plus(999))).processed).toBe(0);
    expect((await queue.runDue(10, plus(1000))).succeeded).toBe(1);
    expect((await queue.runDue(10, plus(5000))).processed).toBe(0);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('two workers racing for the same job: exactly one claims it (compare-and-swap)', async () => {
    const { db } = setup();
    const a = new JobQueue(db as unknown as PrismaClient, { workerId: 'a', now: () => T0 });
    const b = new JobQueue(db as unknown as PrismaClient, { workerId: 'b', now: () => T0 });
    const runs: string[] = [];
    a.register('T', async () => { runs.push('a'); });
    b.register('T', async () => { runs.push('b'); });
    await a.enqueue('T', 'k', {});
    await Promise.all([a.runDue(10, T0), b.runDue(10, T0)]);
    expect(runs).toHaveLength(1);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
  });

  it('retries a failure with exponential backoff, then dead-letters it after max attempts', async () => {
    const { db, queue } = setup();
    queue.register('T', async () => { throw new Error('provider 503'); });
    await queue.enqueue('T', 'k', {}, { maxAttempts: 3 });
    await queue.runDue(10, T0);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'provider 503', runAt: plus(1000) });
    await queue.runDue(10, plus(1000));
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 2, runAt: plus(1000 + 2000) });
    await queue.runDue(10, plus(3000));
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'DEAD', attempts: 3 });
    expect((await queue.runDue(10, plus(999_999))).processed).toBe(0); // dead letters are never retried automatically
  });

  it('a non-retryable failure goes to DEAD at once; an administrator retry gives it a fresh budget', async () => {
    const { db, queue } = setup();
    let fail = true;
    queue.register('T', async () => { if (fail) throw new NonRetryableJobError('needs a human'); });
    const { id } = await queue.enqueue('T', 'k', {});
    await queue.runDue(10, T0);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'DEAD', attempts: 1, lastError: 'needs a human' });
    fail = false;
    await queue.retry(id);
    await queue.whenIdle();
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'SUCCEEDED' });
    await expect(queue.retry(id)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('recovers a job whose worker died (expired lease) — a restart loses nothing', async () => {
    const { db, queue } = setup();
    await queue.enqueue('T', 'k', {});
    Object.assign(db.state.backgroundJobs[0]!, { status: 'PROCESSING', lockedBy: 'dead-worker', lockedUntil: plus(30_000), attempts: 1 });
    const restarted = new JobQueue(db as unknown as PrismaClient, { workerId: 'new', now: () => T0 });
    const handler = vi.fn(async () => undefined);
    restarted.register('T', handler);
    expect((await restarted.runDue(10, plus(10_000))).processed).toBe(0); // lease still valid
    expect((await restarted.runDue(10, plus(31_000))).succeeded).toBe(1);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('a free reschedule (waiting for another step) does not consume a retry', async () => {
    const { db, queue } = setup();
    queue.register('T', async () => ({ kind: 'reschedule', runAt: plus(60_000), free: true }));
    await queue.enqueue('T', 'k', {}, { maxAttempts: 1 });
    await queue.runDue(10, T0);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 0, runAt: plus(60_000) });
  });

  it('a repeating job starts each run with all its attempts, so separate failures over time never end it', async () => {
    const { db, queue } = setup();
    let failOnce = false;
    let day = 0;
    queue.register('DAILY', async () => {
      if (failOnce) { failOnce = false; throw new Error('provider 503'); }
      day += 1;
      return { kind: 'reschedule', runAt: plus(day * 86_400_000), repeats: true };
    });
    await queue.enqueue('DAILY', 'k', {}, { maxAttempts: 3 });
    for (let i = 0; i < 10; i += 1) {
      failOnce = true;
      await queue.runDue(10, plus(i * 86_400_000));
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 1 });
      await queue.runDue(10, plus(i * 86_400_000 + 1000));
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 0, runAt: plus((i + 1) * 86_400_000), lastError: null });
    }
    expect(day).toBe(10);
  });

  it('a worker with an old read never runs a job that another worker has finished and rescheduled', async () => {
    const { db } = setup();
    const runs: string[] = [];
    const worker = (name: string) => {
      const queue = new JobQueue(db as unknown as PrismaClient, { workerId: name, now: () => T0 });
      queue.register('DAILY', async () => { runs.push(name); return { kind: 'reschedule', runAt: plus(86_400_000), repeats: true }; });
      return queue;
    };
    const [fast, slow] = [worker('fast'), worker('slow')];
    await fast.enqueue('DAILY', 'k', {});
    // The slow worker has read the due job, then the fast one runs it completely before the slow one claims it.
    const read = db.backgroundJob.findMany;
    vi.spyOn(db.backgroundJob, 'findMany').mockImplementationOnce(async (args) => {
      const due = structuredClone(await read(args));
      await fast.runDue(10, T0);
      return due;
    });
    expect((await slow.runDue(10, T0)).processed).toBe(0);
    expect(runs).toEqual(['fast']);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 0, runAt: plus(86_400_000), lockedBy: null });
  });

  it('leaves jobs of unknown types untouched (another deployment version may own them)', async () => {
    const { db, queue } = setup();
    await queue.enqueue('FUTURE_TYPE', 'k', {});
    await queue.runDue(10, T0);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 0 });
  });

  it('jobs of types this queue cannot handle never starve the ones it can (batch selection by registered type)', async () => {
    const { db, queue } = setup();
    const handler = vi.fn(async () => undefined);
    queue.register('KNOWN', handler);
    for (let i = 0; i < 30; i += 1) await queue.enqueue('FOREIGN', `f${i}`, {}, { runAt: plus(-60_000 + i) });
    await queue.enqueue('KNOWN', 'known', {}, { runAt: T0 });
    await queue.runDue(25, T0);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(db.state.backgroundJobs.filter((j) => j.type === 'FOREIGN').every((j) => j.status === 'PENDING')).toBe(true);
  });

  it('cancel marks only a pending job', async () => {
    const { db, queue } = setup();
    await queue.enqueue('T', 'k', {});
    expect(await queue.cancel('k', 'moot')).toBe(true);
    expect(await queue.cancel('k', 'moot')).toBe(false);
    expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'CANCELLED', lastError: 'moot' });
  });

  describe('claim fencing (review finding)', () => {
    it.each([['the same worker id', 'w1'], ['a different worker id', 'w2']])('a stale attempt cannot write once %s reclaimed the expired lease', async (_label, secondId) => {
      const db = createInMemoryOrdersPrisma();
      const database = db as unknown as PrismaClient;
      const first = new JobQueue(database, { workerId: 'w1', leaseMs: 1000, now: () => T0 });
      const second = new JobQueue(database, { workerId: secondId, leaseMs: 60_000, now: () => plus(2000) });
      let release!: () => void;
      const blocked = new Promise<void>((resolve) => { release = resolve; });
      first.register('T', async () => { await blocked; return { kind: 'done', result: { by: 'attempt-1' } }; });
      let secondRuns = 0;
      second.register('T', async () => { secondRuns += 1; await new Promise((r) => setTimeout(r, 5)); return { kind: 'done', result: { by: 'attempt-2' } }; });
      await first.enqueue('T', 'k', {});
      const attempt1 = first.runDue(10, T0); // claims, then blocks
      await new Promise((r) => setTimeout(r, 5));
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PROCESSING', attempts: 1 });
      // Lease expired: attempt 2 reclaims (possibly under the same worker id) and is still running when attempt 1 wakes up.
      const attempt2 = second.runDue(10, plus(2000));
      await new Promise((r) => setTimeout(r, 1));
      release();
      await attempt1;
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PROCESSING', attempts: 2 }); // attempt 1 wrote nothing
      await attempt2;
      expect(secondRuns).toBe(1);
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'SUCCEEDED', attempts: 2, result: { by: 'attempt-2' } });
    });

    it('takes the lease from the actual claim time, not from the start of the batch', async () => {
      const db = createInMemoryOrdersPrisma();
      let clock = T0.getTime();
      const queue = new JobQueue(db as unknown as PrismaClient, { workerId: 'w', leaseMs: 60_000, now: () => new Date(clock) });
      const seen: Date[] = [];
      queue.register('T', async (job) => {
        seen.push(db.state.backgroundJobs.find((j) => j.id === job.id)!.lockedUntil);
        clock += 10 * 60_000; // each job takes 10 minutes
      });
      await queue.enqueue('T', 'a', {}); await queue.enqueue('T', 'b', {});
      await queue.runDue(10);
      expect(seen.map((d) => d.getTime() - T0.getTime())).toEqual([60_000, 10 * 60_000 + 60_000]);
    });
  });

  describe('global pause (JOBS_PAUSED) for test / rollback', () => {
    it('pauses polling, immediate kicks and manual retries without losing work; resume runs each job once', async () => {
      const { db, queue } = setup();
      const handler = vi.fn(async () => undefined);
      queue.register('T', handler);
      process.env.JOBS_PAUSED = 'true';
      try {
        await queue.enqueue('T', 'k', {});
        await queue.enqueue('T', 'k', {}); // duplicate enqueue while paused: still one job
        queue.kick('k');
        await queue.whenIdle();
        expect((await queue.runDue(10, plus(1000))).processed).toBe(0);
        expect(await queue.runByDedupeKey('k', plus(1000))).toBe('skipped');
        expect(handler).not.toHaveBeenCalled();
        expect(db.state.backgroundJobs).toHaveLength(1);
        expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 0 });
      } finally {
        delete process.env.JOBS_PAUSED;
      }
      // Restart / resume: a fresh queue on the same table picks the pending job up exactly once.
      const restarted = new JobQueue(db as unknown as PrismaClient, { workerId: 'w2', now: () => T0 });
      restarted.register('T', handler);
      expect((await restarted.runDue(10, plus(1000))).succeeded).toBe(1);
      expect((await restarted.runDue(10, plus(2000))).processed).toBe(0);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('an administrator retry while paused only re-queues the job', async () => {
      const { db, queue } = setup();
      queue.register('T', async () => { throw new NonRetryableJobError('x'); });
      const { id } = await queue.enqueue('T', 'k', {});
      await queue.runDue(10, T0);
      process.env.JOBS_PAUSED = 'true';
      try {
        await queue.retry(id);
        await queue.whenIdle();
        expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', attempts: 0 });
      } finally {
        delete process.env.JOBS_PAUSED;
      }
    });
  });

  describe('long work', () => {
    it('keeps the job while it renews its lease', async () => {
      let now = T0;
      const db = createInMemoryOrdersPrisma();
      const make = (workerId: string) => new JobQueue(db as unknown as PrismaClient, { workerId, leaseMs: 60_000, now: () => now });
      const [slow, other] = [make('slow'), make('other')];
      const taken = vi.fn(async () => undefined);
      other.register('T', taken);
      slow.register('T', async (_job, { renewClaim }) => {
        for (let step = 0; step < 4; step += 1) {
          now = new Date(now.getTime() + 50_000);
          await renewClaim();
          expect((await other.runDue(10, now)).processed).toBe(0);
        }
      });
      await slow.enqueue('T', 'k', {});
      expect((await slow.runDue(10, now)).succeeded).toBe(1);
      expect(taken).not.toHaveBeenCalled();
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
    });

    it('stops when another worker has taken the job over, and leaves its result alone', async () => {
      let now = T0;
      const db = createInMemoryOrdersPrisma();
      const make = (workerId: string) => new JobQueue(db as unknown as PrismaClient, { workerId, leaseMs: 60_000, now: () => now });
      const [slow, other] = [make('slow'), make('other')];
      other.register('T', async () => ({ kind: 'done', result: { by: 'other' } }));
      const after = vi.fn();
      slow.register('T', async (_job, { renewClaim }) => {
        now = plus(61_000);
        await other.runDue(10, now);
        await expect(renewClaim()).rejects.toBeInstanceOf(ClaimLostError);
        await renewClaim();
        after();
      });
      await slow.enqueue('T', 'k', {});
      await slow.runDue(10, T0);
      expect(after).not.toHaveBeenCalled();
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'SUCCEEDED', result: { by: 'other' }, lastError: null });
    });

    it('stores a report with a job that runs again', async () => {
      const { db, queue } = setup();
      queue.register('T', async () => ({ kind: 'reschedule', runAt: plus(5000), free: true, result: { rows: 3 } }));
      await queue.enqueue('T', 'k', {});
      await queue.runDue(10, T0);
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'PENDING', runAt: plus(5000), attempts: 0, result: { rows: 3 } });
    });

    it('retries a job at its original time when that time means something', async () => {
      const { db, queue } = setup();
      const seen: Date[] = [];
      let fail = true;
      queue.register('T', async (job) => { if (fail) throw new NonRetryableJobError('no'); seen.push(job.runAt); });
      const { id } = await queue.enqueue('T', 'k', {}, { runAt: plus(-7_200_000) });
      await queue.runDue(10, T0);
      expect(db.state.backgroundJobs[0]).toMatchObject({ status: 'DEAD' });
      fail = false;
      await queue.retry(id, { keepRunAt: true });
      await queue.whenIdle();
      expect(seen).toEqual([plus(-7_200_000)]);
    });
  });
});

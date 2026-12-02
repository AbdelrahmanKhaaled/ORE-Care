import { logger } from '../../common/utils/logger.js';

/**
 * Once-a-day INBUCO reconciliation (the safety net behind the real-time notifications). In-process timer: the project
 * has no job framework, and a DB single-flight lock in ErpSyncService already prevents two instances from running at once.
 *
 *   ERP_RECONCILIATION_ENABLED=true          (default false: never polls INBUCO unless explicitly enabled)
 *   ERP_RECONCILIATION_TIME=23:30            local end-of-day time, HH:MM (24h)
 *   ERP_RECONCILIATION_UTC_OFFSET=+03:00     offset of that local time (default +03:00, Saudi Arabia)
 */
export interface ReconciliationSchedule {
  enabled: boolean;
  hour: number;
  minute: number;
  /** Minutes east of UTC. */
  offsetMinutes: number;
}

export function parseReconciliationSchedule(source: NodeJS.ProcessEnv = process.env): ReconciliationSchedule {
  const enabled = source.ERP_RECONCILIATION_ENABLED?.trim().toLowerCase() === 'true';
  const time = (source.ERP_RECONCILIATION_TIME?.trim() || '23:30').match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!time) throw new Error('ERP_RECONCILIATION_TIME must be HH:MM (00:00-23:59)');
  const offset = (source.ERP_RECONCILIATION_UTC_OFFSET?.trim() || '+03:00').match(/^([+-])(\d{2}):([0-5]\d)$/);
  if (!offset || Number(offset[2]) > 14) throw new Error('ERP_RECONCILIATION_UTC_OFFSET must look like +03:00');
  const sign = offset[1] === '-' ? -1 : 1;
  return { enabled, hour: Number(time[1]), minute: Number(time[2]), offsetMinutes: sign * (Number(offset[2]) * 60 + Number(offset[3])) };
}

/** The next instant (strictly after `now`) at which the local wall clock shows hour:minute. */
export function nextRunAt(now: Date, schedule: Pick<ReconciliationSchedule, 'hour' | 'minute' | 'offsetMinutes'>): Date {
  const offsetMs = schedule.offsetMinutes * 60_000;
  const local = new Date(now.getTime() + offsetMs);
  let candidate = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), schedule.hour, schedule.minute) - offsetMs;
  if (candidate <= now.getTime()) candidate += 24 * 60 * 60_000;
  return new Date(candidate);
}

export interface SchedulerDeps {
  run: () => Promise<unknown>;
  schedule: ReconciliationSchedule;
  now?: () => Date;
  setTimer?: (callback: () => void, ms: number) => { unref?: () => void };
  clearTimer?: (timer: unknown) => void;
}

export class ReconciliationScheduler {
  private timer: unknown = null;
  private stopped = false;
  private readonly now: () => Date;
  private readonly setTimer: NonNullable<SchedulerDeps['setTimer']>;
  private readonly clearTimer: NonNullable<SchedulerDeps['clearTimer']>;

  constructor(private readonly deps: SchedulerDeps) {
    this.now = deps.now ?? (() => new Date());
    this.setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as NodeJS.Timeout));
  }

  /** Arms the next daily run. Returns the planned time, or null when reconciliation is disabled. */
  start(): Date | null {
    if (!this.deps.schedule.enabled) {
      logger.info('INBUCO daily reconciliation is disabled (set ERP_RECONCILIATION_ENABLED=true to enable)');
      return null;
    }
    this.stopped = false;
    return this.arm();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
  }

  /** Runs one reconciliation now; failures are logged (the previous checkpoint is kept by the sync service). */
  async runOnce(): Promise<void> {
    try {
      await this.deps.run();
      logger.info('INBUCO daily reconciliation finished');
    } catch (error) {
      logger.error(`INBUCO daily reconciliation failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  private arm(): Date {
    const at = nextRunAt(this.now(), this.deps.schedule);
    const handle = this.setTimer(() => {
      this.timer = null;
      void this.runOnce().finally(() => {
        if (!this.stopped) this.arm();
      });
    }, Math.max(0, at.getTime() - this.now().getTime()));
    handle.unref?.();
    this.timer = handle;
    logger.info(`INBUCO daily reconciliation scheduled for ${at.toISOString()}`);
    return at;
  }
}

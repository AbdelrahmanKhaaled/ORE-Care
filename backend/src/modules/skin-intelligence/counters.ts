import { logger } from '../../common/utils/logger.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';

/** What no other table records. The label is an outcome or reason code, never an ID and never an answer. */
export type CounterMetric =
  /** Every request for a new routine, by outcome. */
  | 'ROUTINE_REQUEST'
  /** Why a request was refused before products were looked at. */
  | 'ROUTINE_BLOCKED'
  /** Products put in the cart from a routine. */
  | 'ROUTINE_CART_PRODUCT'
  /** Runs of reminder jobs, by outcome. */
  | 'ROUTINE_REMINDER'
  /** Sections in answers of the API: `SECTION:BASIS`. An answer is not proof that anybody saw it. */
  | 'SECTION_SHOWN'
  /** Requested sections without a result: `SECTION:REASON`. */
  | 'SECTION_OMITTED'
  /** Products left out of a personal ranking, by reason. Decisions about products, not customers. */
  | 'PERSONAL_EXCLUSION';

export type CountEvent = (metric: CounterMetric, label: string, count?: number) => void;

const FLUSH_MS = 10_000;

/**
 * Anonymous daily totals. They are collected in memory and written together every few seconds, so counting never slows a
 * request down or fails it. A server that is killed loses at most the last seconds: these numbers show trends, they are not a
 * ledger. Everything that must be exact is counted from the business tables instead.
 */
export class OperationalCounters {
  private waiting = new Map<string, { day: string; metric: CounterMetric; label: string; total: number }>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: Pick<PrismaClient, '$executeRaw'>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  readonly add: CountEvent = (metric, label, count = 1) => {
    if (count <= 0) return;
    const day = this.now().toISOString().slice(0, 10);
    this.keep({ day, metric, label: label.slice(0, 80), total: count });
    if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), FLUSH_MS);
      this.timer.unref();
    }
  };

  /** Adds what was collected. Two servers can do this at once: the database adds the numbers up. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const rows = [...this.waiting.values()];
    this.waiting = new Map();
    if (rows.length === 0) return;
    // The same order everywhere, so that two servers never wait for each other.
    rows.sort((a, b) => (`${a.day}|${a.metric}|${a.label}` < `${b.day}|${b.metric}|${b.label}` ? -1 : 1));
    try {
      const at = this.now();
      const values = rows.map((row) => Prisma.sql`(${row.day}, ${row.metric}, ${row.label}, ${row.total}, ${at})`);
      await this.prisma.$executeRaw(Prisma.sql`
        INSERT INTO skin_intelligence_counters_daily (day, metric, label, total, updated_at) VALUES ${Prisma.join(values)} AS fresh
        ON DUPLICATE KEY UPDATE total = skin_intelligence_counters_daily.total + fresh.total, updated_at = fresh.updated_at`);
    } catch (error) {
      // Written with the next ones. There are few different keys, so this cannot grow without limit.
      rows.forEach((row) => this.keep(row));
      logger.warn('The daily counters could not be saved', error instanceof Error ? error.message : undefined);
    }
  }

  private keep(row: { day: string; metric: CounterMetric; label: string; total: number }): void {
    const key = `${row.day}|${row.metric}|${row.label}`;
    const known = this.waiting.get(key);
    if (known) known.total += row.total;
    else this.waiting.set(key, { ...row });
  }
}

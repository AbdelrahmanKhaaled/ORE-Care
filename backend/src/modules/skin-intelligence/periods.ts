import type { RangeQuery } from './skin-intelligence.validation.js';

const DAY = 24 * 60 * 60_000;
export const SMALL_COHORT = 10;

export interface Period {
  /** Whole UTC days, both included. */
  from: string;
  to: string;
  interval: 'day' | 'week';
  timezone: 'UTC';
}

export const dayOf = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (day: string, days: number) => dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY));

/** The last 30 days unless asked otherwise. More than a quarter is shown by week. */
export function periodOf({ from, to, interval }: Pick<RangeQuery, 'from' | 'to' | 'interval'>, now: Date): Period {
  const last = to ?? dayOf(now);
  const first = from ?? addDays(last, -29);
  const days = (Date.parse(last) - Date.parse(first)) / DAY + 1;
  return { from: first, to: last, interval: interval ?? (days > 92 ? 'week' : 'day'), timezone: 'UTC' };
}

/** Start and end as moments: from is included, until is not. */
export const momentsOf = (period: Period) => ({ since: new Date(`${period.from}T00:00:00Z`), until: new Date(`${addDays(period.to, 1)}T00:00:00Z`) });

const monday = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/**
 * One point per day or week. A period without activity is zero; a period before anything was recorded is null, because
 * nobody knows what happened then. A week that starts before the range only holds the days inside it.
 */
export function seriesOf<K extends string>(period: Period, fields: readonly K[], rows: ReadonlyArray<{ day: string } & Record<K, number>>, availableFrom: string | null): Array<{ start: string } & Record<K, number | null>> {
  const bucket = (day: string) => (period.interval === 'week' ? monday(day) : day);
  const points = new Map<string, { start: string } & Record<K, number | null>>();
  for (let day = period.from; day <= period.to; day = addDays(day, 1)) {
    const start = bucket(day);
    const known = availableFrom !== null && day >= availableFrom;
    const point = points.get(start) ?? ({ start, ...Object.fromEntries(fields.map((field) => [field, null])) } as { start: string } & Record<K, number | null>);
    if (known) for (const field of fields) (point as Record<K, number | null>)[field] = point[field] ?? 0;
    points.set(start, point);
  }
  for (const row of rows) {
    const point = points.get(bucket(row.day)) as Record<K, number | null> | undefined;
    if (point) for (const field of fields) point[field] = (point[field] ?? 0) + row[field];
  }
  return [...points.values()];
}

/** A share of a whole, or null when there is no whole. */
export const rate = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 10_000) / 10_000 : null);

export const tooFew = (count: number) => count > 0 && count < SMALL_COHORT;

/**
 * Counts of customers below the threshold are not shown. When only one is hidden it could be worked out from the total, so
 * the next smallest is hidden with it.
 */
export function suppress<T extends { count: number }>(rows: readonly T[]): Array<Omit<T, 'count'> & { count: number | null }> {
  const hidden = new Set(rows.filter((row) => tooFew(row.count)));
  if (hidden.size === 1) {
    const [next] = rows.filter((row) => row.count >= SMALL_COHORT).sort((a, b) => a.count - b.count);
    if (next) hidden.add(next);
  }
  return rows.map((row) => ({ ...row, count: hidden.has(row) ? null : row.count }));
}

import type { OrderStatus } from '../../../generated/prisma/enums.js';
import { COMPLETED_ORDER_STATUSES } from '../dashboard/dashboard.repository.js';
import type { AnalyticsResponse, TrendGranularity } from '../admin.types.js';
import type { DateRange, OrderTimelineEntry } from './analytics.repository.js';

const COMPLETED: readonly OrderStatus[] = COMPLETED_ORDER_STATUSES;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAILY_SPAN_DAYS = 62;
const MAX_WEEKLY_SPAN_DAYS = 371;

type TrendPoint = AnalyticsResponse['salesTrend']['points'][number];

/** Daily up to ~2 months, weekly up to ~1 year, monthly beyond that. */
export function pickGranularity(start: Date, end: Date): TrendGranularity {
  const spanDays = (end.getTime() - start.getTime()) / DAY_MS;
  if (spanDays <= MAX_DAILY_SPAN_DAYS) return 'day';
  if (spanDays <= MAX_WEEKLY_SPAN_DAYS) return 'week';
  return 'month';
}

/** Start of the UTC bucket containing `date`; weeks start on Monday. */
export function bucketStart(date: Date, granularity: TrendGranularity): Date {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  if (granularity === 'week') {
    const daysSinceMonday = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  } else if (granularity === 'month') {
    start.setUTCDate(1);
  }
  return start;
}

function nextBucket(date: Date, granularity: TrendGranularity): Date {
  const next = new Date(date);
  if (granularity === 'day') next.setUTCDate(next.getUTCDate() + 1);
  else if (granularity === 'week') next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  return next;
}

const periodKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Buckets orders and customer sign-ups over the requested range (or the span of
 * the data when the range is open), filling empty periods with zeros.
 * Revenue counts completed orders only, matching the sales summary.
 */
export function buildSalesTrend(
  range: DateRange,
  orders: OrderTimelineEntry[],
  signups: Date[],
  now: Date = new Date(),
): AnalyticsResponse['salesTrend'] {
  const earliest = [orders[0]?.placedAt, signups[0]].filter((d): d is Date => d instanceof Date);
  const start = range.from ?? (earliest.length > 0 ? new Date(Math.min(...earliest.map((d) => d.getTime()))) : undefined);
  const end = range.to ?? now;

  if (!start || start > end) return { granularity: 'day', points: [] };

  const granularity = pickGranularity(start, end);
  const points = new Map<string, TrendPoint>();

  for (let cursor = bucketStart(start, granularity); cursor <= end; cursor = nextBucket(cursor, granularity)) {
    const period = periodKey(cursor);
    points.set(period, { period, orders: 0, completedOrders: 0, revenue: 0, newCustomers: 0 });
  }

  for (const order of orders) {
    const point = points.get(periodKey(bucketStart(order.placedAt, granularity)));
    if (!point) continue;
    point.orders += 1;
    if (COMPLETED.includes(order.status)) {
      point.completedOrders += 1;
      point.revenue = Math.round((point.revenue + order.totalAmount) * 100) / 100;
    }
  }

  for (const signup of signups) {
    const point = points.get(periodKey(bucketStart(signup, granularity)));
    if (point) point.newCustomers += 1;
  }

  return { granularity, points: [...points.values()] };
}

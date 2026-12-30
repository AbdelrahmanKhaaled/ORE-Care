import type { UsageFrequency } from '../../generated/prisma/enums.js';

/** Calendar arithmetic of schedules and reminders. A time belongs to the customer's time zone, daylight saving included. */
export interface LocalMoment {
  /** YYYY-MM-DD */
  date: string;
  /** 0 = Sunday */
  weekday: number;
}

function localParts(at: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at);
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { year: n('year'), month: n('month'), day: n('day'), asUtc: Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) };
}

export function localMoment(at: Date, timezone: string): LocalMoment {
  const { year, month, day } = localParts(at, timezone);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return { date: utc.toISOString().slice(0, 10), weekday: utc.getUTCDay() };
}

function toInstant(wallClockUtc: number, timezone: string): Date {
  const offset = (at: number) => localParts(new Date(at), timezone).asUtc - at;
  const guess = wallClockUtc - offset(wallClockUtc);
  // The offset at the guess can differ from the one at the wall clock when the clocks change that day.
  return new Date(wallClockUtc - offset(guess));
}

/** The next moment after `after` at which the customer's clock shows `time` (HH:MM). */
export function nextOccurrence(time: string, timezone: string, after: Date): Date {
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  const { year, month, day } = localParts(after, timezone);
  for (let offset = 0; ; offset += 1) {
    const instant = toInstant(Date.UTC(year, month - 1, day + offset, hours, minutes), timezone);
    if (instant.getTime() > after.getTime()) return instant;
  }
}

/** Why the chosen weekdays are not allowed for this product; null when they are. */
export function dayProblem(frequency: UsageFrequency | null, maxUsesPerWeek: number | null, days: readonly number[]): string | null {
  if (frequency === 'DAILY') return 'This product is used every day';
  if (frequency === 'EVERY_OTHER_DAY') {
    const adjacent = days.some((day) => days.includes((day + 1) % 7));
    return adjacent ? 'This product may not be used on two days in a row' : null;
  }
  if (frequency === 'WEEKLY_LIMIT' && maxUsesPerWeek !== null) {
    return days.length > maxUsesPerWeek ? `This product may be used up to ${maxUsesPerWeek} times a week` : null;
  }
  return 'This product is used only when needed, so it has no fixed days';
}

/** A product that is not used every day is due only on days the customer chose. */
export const isDueOn = (step: { usageFrequency: UsageFrequency | null; scheduledDays: unknown }, weekday: number): boolean =>
  step.usageFrequency === 'DAILY' || (Array.isArray(step.scheduledDays) && step.scheduledDays.includes(weekday));

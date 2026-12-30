import { presetRange, todayUtc } from "@/features/analytics/utils/analytics-range";
import type { DateRange } from "@/types/skin-intelligence";

export const RANGE_DAYS = [7, 30, 90, 365] as const;
export const MAX_DAYS = 366;
const PRESETS = { 7: "7d", 30: "30d", 90: "90d", 365: "12m" } as const;

/** The last days in UTC, with today. */
export const lastDays = (days: (typeof RANGE_DAYS)[number], today = todayUtc()): DateRange => presetRange(PRESETS[days], today);

/** The same rule as the server, so that an impossible period is never sent. */
export function isValidRange({ from, to }: DateRange, today = todayUtc()): boolean {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  return days >= 1 && days <= MAX_DAYS && to <= today;
}

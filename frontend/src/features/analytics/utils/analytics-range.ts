import type { AnalyticsQuery } from "@/services/api/analytics.api";
import type { AnalyticsFilterValues, AnalyticsGranularity, RangePreset } from "../types/analytics.types";

/**
 * Ranges are whole UTC calendar days so they line up with the backend's UTC
 * trend buckets.
 */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function shiftDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const PRESET_DAYS: Record<Exclude<RangePreset, "all" | "custom">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "12m": 365,
};

export const PRESET_LABEL: Record<RangePreset, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  "12m": "12 months",
  all: "All time",
  custom: "Custom",
};

export function presetRange(preset: RangePreset, today: string): { from: string; to: string } {
  if (preset === "all") return { from: "", to: "" };
  if (preset === "custom") return { from: shiftDays(today, -29), to: today };
  return { from: shiftDays(today, -(PRESET_DAYS[preset] - 1)), to: today };
}

export function defaultAnalyticsFilters(today: string = todayUtc()): AnalyticsFilterValues {
  return { preset: "30d", ...presetRange("30d", today), top: 10 };
}

export function toAnalyticsQuery(filters: AnalyticsFilterValues): AnalyticsQuery {
  if (filters.preset === "all") return { top: filters.top };
  return {
    from: `${filters.from}T00:00:00.000Z`,
    to: `${filters.to}T23:59:59.999Z`,
    top: filters.top,
  };
}

const utcDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

export function formatRangeLabel(filters: AnalyticsFilterValues): string {
  if (filters.preset === "all") return "All time";
  const options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" };
  return `${utcDate(filters.from).toLocaleDateString(undefined, options)} – ${utcDate(filters.to).toLocaleDateString(undefined, options)}`;
}

/** Short axis label for a trend bucket. */
export function formatPeriodTick(period: string, granularity: AnalyticsGranularity): string {
  const date = utcDate(period);
  if (granularity === "month") {
    return date.toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" });
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

/** Full tooltip label for a trend bucket. */
export function formatPeriodLabel(period: string, granularity: AnalyticsGranularity): string {
  const date = utcDate(period);
  if (granularity === "month") {
    return date.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  }
  const label = date.toLocaleDateString(undefined, { weekday: granularity === "day" ? "short" : undefined, month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return granularity === "week" ? `Week of ${label}` : label;
}

export const GRANULARITY_LABEL: Record<AnalyticsGranularity, string> = {
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
};

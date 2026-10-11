import type { AnalyticsData } from "@/types/admin";

export type { AnalyticsData, AnalyticsGranularity, AnalyticsTrendPoint } from "@/types/admin";

export type RangePreset = "7d" | "30d" | "90d" | "12m" | "all" | "custom";

export type TopN = 5 | 10 | 20 | 50;

export interface AnalyticsFilterValues {
  preset: RangePreset;
  /** Inclusive UTC calendar dates (YYYY-MM-DD); empty for "all". */
  from: string;
  to: string;
  top: TopN;
}

export type SkinBreakdown = AnalyticsData["skinStatistics"]["skinTypes"];

export interface RankingRow {
  id: string;
  name: string;
  href?: string;
  quantitySold: number;
  revenue: number;
}

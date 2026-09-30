import { get } from "./client";
import type { AnalyticsData } from "@/types/admin";

export interface AnalyticsQuery {
  from?: string;
  to?: string;
  top?: number;
}

export async function getAnalytics(query?: AnalyticsQuery): Promise<AnalyticsData> {
  return get<AnalyticsData>("/admin/analytics", query as Record<string, unknown>);
}

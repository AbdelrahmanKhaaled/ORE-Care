"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getAnalytics, type AnalyticsQuery } from "@/services/api/analytics.api";
import { adminKeys } from "@/lib/query-keys";
import type { AnalyticsData } from "../types/analytics.types";

export function useAnalytics(query: AnalyticsQuery) {
  return useQuery<AnalyticsData>({
    queryKey: adminKeys.analytics(query),
    queryFn: () => getAnalytics(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 5,
  });
}

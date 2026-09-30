"use client";

import { useQuery } from "@tanstack/react-query";
import { getDashboardStats } from "@/services/api/dashboard.api";
import { adminKeys } from "@/lib/query-keys";
import type { DashboardStats } from "@/types/admin";

export function useDashboardData() {
  return useQuery<DashboardStats>({
    queryKey: adminKeys.dashboard(),
    queryFn: getDashboardStats,
    staleTime: 1000 * 60 * 2,
  });
}

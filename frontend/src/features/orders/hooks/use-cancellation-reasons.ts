"use client";

import { useQuery } from "@tanstack/react-query";
import { getCancellationReasons } from "@/services/api/orders.api";
import { adminKeys } from "@/lib/query-keys";

/** The backend's supported cancellation reason codes with localized labels (static data: cached for the session). */
export function useCancellationReasons(enabled = true) {
  return useQuery({
    queryKey: adminKeys.orders.cancellationReasons(),
    queryFn: getCancellationReasons,
    staleTime: Infinity,
    enabled,
  });
}

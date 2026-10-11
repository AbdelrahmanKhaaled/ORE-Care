"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { LOYALTY_PAGE_SIZE } from "@/features/loyalty/lib/loyalty";
import { queryKeys } from "@/lib/query-keys";
import { getLoyaltySummary, getLoyaltyTransactions } from "@/services/loyalty.service";
import { useAuthStore } from "@/stores/auth.store";

function useAuthenticated() {
  return useAuthStore((state) => state.status === "authenticated");
}

export function useLoyaltySummary() {
  const authenticated = useAuthenticated();
  return useQuery({ queryKey: queryKeys.customer.loyaltySummary(), queryFn: getLoyaltySummary, enabled: authenticated });
}

/** One page of the points history, newest first; the previous page stays visible while the next loads. */
export function useLoyaltyHistory(page: number) {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.loyaltyHistory(page),
    queryFn: () => getLoyaltyTransactions({ page, limit: LOYALTY_PAGE_SIZE }),
    enabled: authenticated,
    placeholderData: keepPreviousData,
  });
}

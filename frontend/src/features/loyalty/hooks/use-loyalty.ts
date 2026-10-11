"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  getLoyaltyCustomer,
  getLoyaltyCustomers,
  getLoyaltyTransactions,
  type LoyaltyCustomerListQuery,
  type LoyaltyTransactionListQuery,
} from "@/services/api/loyalty.api";
import { adminKeys } from "@/lib/query-keys";

export function useLoyaltyCustomers(query: LoyaltyCustomerListQuery) {
  return useQuery({
    queryKey: adminKeys.loyalty.customers(query),
    queryFn: () => getLoyaltyCustomers(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

export function useLoyaltyCustomer(userId: string) {
  return useQuery({
    queryKey: adminKeys.loyalty.customer(userId),
    queryFn: () => getLoyaltyCustomer(userId),
    staleTime: 1000 * 30,
  });
}

export function useLoyaltyTransactions(query: LoyaltyTransactionListQuery) {
  return useQuery({
    queryKey: adminKeys.loyalty.transactions(query),
    queryFn: () => getLoyaltyTransactions(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

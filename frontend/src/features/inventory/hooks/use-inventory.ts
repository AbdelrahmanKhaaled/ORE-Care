"use client";

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import {
  getInventory,
  getStockMovements,
  type InventoryListQuery,
  type MovementListQuery,
} from "@/services/api/inventory.api";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, InventoryItem, VariantMovementsResponse } from "@/types/admin";

export function useInventory(query: InventoryListQuery) {
  return useQuery<PaginatedResult<InventoryItem>>({
    queryKey: adminKeys.inventory.list(query),
    queryFn: () => getInventory(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

const SUMMARY_QUERIES: Array<{ key: "total" | "low" | "out"; query: InventoryListQuery }> = [
  { key: "total", query: { page: 1, limit: 1 } },
  { key: "low", query: { page: 1, limit: 1, stockStatus: "low" } },
  { key: "out", query: { page: 1, limit: 1, stockStatus: "out" } },
];

/** Variant counts per stock bucket, read from the list endpoint's pagination totals. */
export function useInventorySummary() {
  return useQueries({
    queries: SUMMARY_QUERIES.map(({ query }) => ({
      queryKey: adminKeys.inventory.list(query),
      queryFn: () => getInventory(query),
      staleTime: 1000 * 30,
    })),
    combine: (results) => ({
      counts: Object.fromEntries(
        SUMMARY_QUERIES.map(({ key }, index) => [key, results[index]?.data?.pagination.total])
      ) as Record<"total" | "low" | "out", number | undefined>,
      isPending: results.some((result) => result.isPending),
      isError: results.some((result) => result.isError),
      refetch: () => Promise.all(results.map((result) => result.refetch())),
    }),
  });
}

export function useInventoryMovements(variantId: string | null, query: MovementListQuery) {
  return useQuery<VariantMovementsResponse>({
    queryKey: adminKeys.inventory.movements(variantId, query),
    queryFn: () => getStockMovements(variantId as string, query),
    enabled: Boolean(variantId),
    placeholderData: keepPreviousData,
  });
}

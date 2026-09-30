"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getInventory,
  getStockMovements,
  adjustStock,
  type InventoryListQuery,
  type StockAdjustmentInput,
} from "@/services/api/inventory.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, InventoryItem, StockMovement } from "@/types/admin";

export function useInventory(query: InventoryListQuery) {
  return useQuery<PaginatedResult<InventoryItem>>({
    queryKey: adminKeys.inventory.list(query),
    queryFn: () => getInventory(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

export function useStockMovements(variantId: string | null) {
  return useQuery<PaginatedResult<StockMovement>>({
    queryKey: adminKeys.inventory.movements(variantId),
    queryFn: () => getStockMovements(variantId as string),
    enabled: Boolean(variantId),
  });
}

export function useAdjustStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ variantId, input }: { variantId: string; input: StockAdjustmentInput }) =>
      adjustStock(variantId, input),
    onSuccess: (data) => {
      notifySuccess(`Stock adjusted to ${data.inventory.quantityOnHand} units`);
      queryClient.invalidateQueries({ queryKey: adminKeys.inventory.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
    },
    onError: (error) => {
      notifyError(error, "Failed to adjust stock");
    },
  });
}

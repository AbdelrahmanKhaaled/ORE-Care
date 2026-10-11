"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { adjustStock, type StockAdjustmentInput } from "@/services/api/inventory.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";

/** Stock feeds the dashboard alerts and product stock columns, so those views refresh too. */
export function useAdjustStock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ variantId, input }: { variantId: string; input: StockAdjustmentInput; sku: string }) =>
      adjustStock(variantId, input),
    onSuccess: (data, { sku }) => {
      notifySuccess(`${sku} stock updated to ${data.inventory.quantityOnHand.toLocaleString()} units`);
      queryClient.invalidateQueries({ queryKey: adminKeys.inventory.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
      queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
    },
    onError: (error) => {
      notifyError(error, "Failed to adjust stock");
    },
  });
}

"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateProduct } from "@/services/api/products.api";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { ProductFormValues } from "../types/product.types";
import { syncVariantStock, toUpdatePayload } from "../utils/product-form";

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values }: { id: string; values: ProductFormValues }) => {
      const product = await updateProduct(id, toUpdatePayload(values));
      const stock = await syncVariantStock(values.variants, product);
      return { product, stock };
    },
    onSuccess: ({ product, stock }) => {
      notifySuccess(`Product "${product.name}" updated`);
      if (stock.failed.length > 0) {
        notifyWarning(`Stock was not updated for ${stock.failed.join(", ")}. Adjust it from Inventory.`);
      }
      queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.inventory.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
    },
    onError: (error) => {
      notifyError(error, "Failed to update product");
    },
  });
}

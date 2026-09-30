"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createProduct } from "@/services/api/products.api";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { ProductFormValues } from "../types/product.types";
import { syncVariantStock, toCreatePayload } from "../utils/product-form";

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: ProductFormValues) => {
      const product = await createProduct(toCreatePayload(values));
      const stock = await syncVariantStock(values.variants, product);
      return { product, stock };
    },
    onSuccess: ({ product, stock }) => {
      notifySuccess(`Product "${product.name}" created`);
      if (stock.failed.length > 0) {
        notifyWarning(`Initial stock was not saved for ${stock.failed.join(", ")}. Set it from Inventory.`);
      }
      queryClient.setQueryData(adminKeys.products.detail(product.id), product);
      queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.inventory.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
    },
    onError: (error) => {
      notifyError(error, "Failed to create product");
    },
  });
}

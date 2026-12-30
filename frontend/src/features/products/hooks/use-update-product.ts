"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateProductEnrichment } from "@/services/api/products.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { ProductEnrichmentValues } from "../types/product.types";
import { toEnrichmentPayload } from "../utils/product-form";

/** Saves the local enrichment of an ERP product (never ERP-owned fields). */
export function useUpdateProductEnrichment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, values }: { id: string; values: ProductEnrichmentValues }) =>
      updateProductEnrichment(id, toEnrichmentPayload(values)),
    onSuccess: (product) => {
      notifySuccess(`"${product.name}" updated`);
      queryClient.setQueryData(adminKeys.products.detail(product.id), product);
      void queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
      // The ingredients text is shown for reference there, and changing it can withdraw an approval.
      void queryClient.invalidateQueries({ queryKey: adminKeys.productIntelligence.all });
    },
    onError: (error) => {
      notifyError(error, "Failed to update the product");
    },
  });
}

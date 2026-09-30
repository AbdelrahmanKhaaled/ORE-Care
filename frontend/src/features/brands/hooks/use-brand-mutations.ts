"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createBrand, deleteBrand, updateBrand } from "@/services/api/catalog.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { BrandFormValues } from "../types/brand.types";
import { toBrandPayload } from "../utils/brand-form";

/** Product lists and forms show brand names, so they are refreshed with every brand change. */
function useInvalidateBrands() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: adminKeys.brands.all });
    queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
  };
}

export function useCreateBrand() {
  const invalidate = useInvalidateBrands();
  return useMutation({
    mutationFn: (values: BrandFormValues) => createBrand(toBrandPayload(values)),
    onSuccess: (brand) => {
      notifySuccess(`Brand "${brand.name}" created`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to create brand"),
  });
}

export function useUpdateBrand() {
  const invalidate = useInvalidateBrands();
  return useMutation({
    mutationFn: ({ id, values }: { id: string; values: BrandFormValues }) => updateBrand(id, toBrandPayload(values)),
    onSuccess: (brand) => {
      notifySuccess(`Brand "${brand.name}" updated`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to update brand"),
  });
}

export function useDeleteBrand() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateBrands();
  return useMutation({
    mutationFn: (id: string) => deleteBrand(id),
    onSuccess: (_data, id) => {
      notifySuccess("Brand deleted");
      queryClient.removeQueries({ queryKey: adminKeys.brands.detail(id) });
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to delete brand"),
  });
}

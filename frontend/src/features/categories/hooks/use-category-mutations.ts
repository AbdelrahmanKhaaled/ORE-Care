"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createCategory, deleteCategory, updateCategory } from "@/services/api/catalog.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { CategoryFormValues } from "../types/category.types";
import { toCategoryPayload } from "../utils/category-tree";

/** Product lists and forms show category names, so they are refreshed with every category change. */
function useInvalidateCategories() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: adminKeys.categories.all });
    queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
  };
}

export function useCreateCategory() {
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationFn: (values: CategoryFormValues) => createCategory(toCategoryPayload(values)),
    onSuccess: (category) => {
      notifySuccess(`Category "${category.name}" created`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to create category"),
  });
}

export function useUpdateCategory() {
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationFn: ({ id, values }: { id: string; values: CategoryFormValues }) =>
      updateCategory(id, toCategoryPayload(values)),
    onSuccess: (category) => {
      notifySuccess(`Category "${category.name}" updated`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to update category"),
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateCategories();
  return useMutation({
    mutationFn: (id: string) => deleteCategory(id),
    onSuccess: (_data, id) => {
      notifySuccess("Category deleted");
      queryClient.removeQueries({ queryKey: adminKeys.categories.detail(id) });
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to delete category"),
  });
}

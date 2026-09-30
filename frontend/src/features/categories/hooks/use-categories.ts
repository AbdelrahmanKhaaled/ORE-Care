"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getCategories, getCategoryById, type CategoryListQuery } from "@/services/api/catalog.api";
import { adminKeys } from "@/lib/query-keys";
import type { CategoryItem, PaginatedResult } from "@/types/admin";

export function useCategories(query: CategoryListQuery = {}) {
  return useQuery<PaginatedResult<CategoryItem>>({
    queryKey: adminKeys.categories.list(query),
    queryFn: () => getCategories(query),
    placeholderData: keepPreviousData,
  });
}

export function useCategoryDetail(id: string | null) {
  return useQuery<CategoryItem>({
    queryKey: adminKeys.categories.detail(id),
    queryFn: () => getCategoryById(id as string),
    enabled: Boolean(id),
  });
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

async function getAllCategories(): Promise<CategoryItem[]> {
  const items: CategoryItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const result = await getCategories({ page, limit: PAGE_LIMIT });
    items.push(...result.items);
    if (page >= result.pagination.totalPages) break;
  }
  return items;
}

/** Every category (all pages), used to build the hierarchy for parent pickers and sub-category lists. */
export function useAllCategories() {
  return useQuery<CategoryItem[]>({
    queryKey: [...adminKeys.categories.all, "tree"],
    queryFn: getAllCategories,
  });
}

"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  getProducts,
  getProductById,
  getSkinTypes,
  getSkinConcerns,
  getBeautyGoals,
  type ProductListQuery,
} from "@/services/api/products.api";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, ProductSummary, ProductDetail, SkinOption } from "@/types/admin";

export function useProducts(query: ProductListQuery) {
  return useQuery<PaginatedResult<ProductSummary>>({
    queryKey: adminKeys.products.list(query),
    queryFn: () => getProducts(query),
    placeholderData: keepPreviousData,
  });
}

export function useProductDetail(id: string | null) {
  return useQuery<ProductDetail>({
    queryKey: adminKeys.products.detail(id),
    queryFn: () => getProductById(id as string),
    enabled: Boolean(id),
  });
}

const SKIN_OPTION_FETCHERS = {
  skinTypes: getSkinTypes,
  skinConcerns: getSkinConcerns,
  beautyGoals: getBeautyGoals,
} as const;

/** Reference data changes rarely, so it is cached for the whole session. */
export function useSkinOptions(kind: keyof typeof SKIN_OPTION_FETCHERS) {
  return useQuery<SkinOption[]>({
    queryKey: [...adminKeys.all, "skin-options", kind],
    queryFn: SKIN_OPTION_FETCHERS[kind],
    staleTime: Infinity,
  });
}

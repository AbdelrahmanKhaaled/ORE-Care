"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  getProducts,
  getProductById,
  type ProductListQuery,
} from "@/services/api/products.api";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, ProductSummary, ProductDetail } from "@/types/admin";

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

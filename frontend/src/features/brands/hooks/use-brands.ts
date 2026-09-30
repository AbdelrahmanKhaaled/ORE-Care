"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getBrandById, getBrands, type CatalogListQuery } from "@/services/api/catalog.api";
import { adminKeys } from "@/lib/query-keys";
import type { BrandItem, PaginatedResult } from "@/types/admin";

export function useBrands(query: CatalogListQuery = {}) {
  return useQuery<PaginatedResult<BrandItem>>({
    queryKey: adminKeys.brands.list(query),
    queryFn: () => getBrands(query),
    placeholderData: keepPreviousData,
  });
}

export function useBrandDetail(id: string | null) {
  return useQuery<BrandItem>({
    queryKey: adminKeys.brands.detail(id),
    queryFn: () => getBrandById(id as string),
    enabled: Boolean(id),
  });
}

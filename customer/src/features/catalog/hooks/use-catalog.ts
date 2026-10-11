"use client";

import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";

import { useHydrated } from "@/features/auth/hooks/use-hydrated";
import { queryKeys } from "@/lib/query-keys";
import { getBrand, getCategory, getProduct, listBrands, listCategories, listProducts } from "@/services/catalog.service";
import type { ProductQuery } from "@/types/catalog";

/** Categories and brands change rarely; products move with stock, prices and ratings. */
const TAXONOMY_STALE_MS = 10 * 60_000;
const TAXONOMY_GC_MS = 30 * 60_000;
const PRODUCTS_STALE_MS = 2 * 60_000;
/** The product page shows live stock, so it refreshes sooner than listings. */
const PRODUCT_DETAIL_STALE_MS = 60_000;

/**
 * The server HTML always shows the loading state. A Suspense boundary can hydrate after another
 * component already filled the cache, so the hydration render reports "pending" too and the data
 * appears one commit later. Client-side navigations are unaffected and render cached data at once.
 */
function useHydrationSafe<TData, TError>(result: UseQueryResult<TData, TError>): UseQueryResult<TData, TError> {
  const hydrated = useHydrated();
  if (hydrated || result.isPending) return result;
  return {
    ...result,
    data: undefined,
    error: null,
    status: "pending",
    isPending: true,
    isLoading: true,
    isSuccess: false,
    isError: false,
    isPlaceholderData: false,
  } as UseQueryResult<TData, TError>;
}

export function useCategories() {
  return useHydrationSafe(
    useQuery({
      queryKey: queryKeys.catalog.categories(),
      queryFn: listCategories,
      staleTime: TAXONOMY_STALE_MS,
      gcTime: TAXONOMY_GC_MS,
    }),
  );
}

export function useCategory(slug: string) {
  return useHydrationSafe(
    useQuery({
      queryKey: queryKeys.catalog.category(slug),
      queryFn: () => getCategory(slug),
      staleTime: TAXONOMY_STALE_MS,
      gcTime: TAXONOMY_GC_MS,
    }),
  );
}

export function useBrands() {
  return useHydrationSafe(
    useQuery({
      queryKey: queryKeys.catalog.brands(),
      queryFn: listBrands,
      staleTime: TAXONOMY_STALE_MS,
      gcTime: TAXONOMY_GC_MS,
    }),
  );
}

export function useBrand(slug: string) {
  return useHydrationSafe(
    useQuery({
      queryKey: queryKeys.catalog.brand(slug),
      queryFn: () => getBrand(slug),
      staleTime: TAXONOMY_STALE_MS,
      gcTime: TAXONOMY_GC_MS,
    }),
  );
}

/** Keeps the previous page on screen while the next one loads, so pagination never collapses the grid. */
export function useProducts(query: ProductQuery, { enabled = true }: { enabled?: boolean } = {}) {
  return useHydrationSafe(
    useQuery({
      queryKey: queryKeys.catalog.products(query),
      queryFn: () => listProducts(query),
      staleTime: PRODUCTS_STALE_MS,
      placeholderData: keepPreviousData,
      enabled,
    }),
  );
}

export function useProduct(slug: string) {
  return useHydrationSafe(
    useQuery({
      queryKey: queryKeys.catalog.product(slug),
      queryFn: () => getProduct(slug),
      staleTime: PRODUCT_DETAIL_STALE_MS,
    }),
  );
}

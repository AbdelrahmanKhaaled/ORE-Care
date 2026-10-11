"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import { parseProductFilters, patchFilterParams, type ProductFilters } from "@/features/catalog/lib/product-filters";

/**
 * URL-backed product filters. Typing replaces the history entry; choosing a filter or a page
 * pushes one, so Back steps through what the customer actually picked.
 */
export function useProductFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const current = searchParams.toString();

  const filters = useMemo(() => parseProductFilters(new URLSearchParams(current)), [current]);

  const update = useCallback(
    (patch: Partial<ProductFilters>, { replace = false }: { replace?: boolean } = {}) => {
      const next = patchFilterParams(current, patch);
      if (next === current) return;
      const href = next ? `${pathname}?${next}` : pathname;
      if (replace) router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    },
    [current, pathname, router],
  );

  return { filters, update };
}

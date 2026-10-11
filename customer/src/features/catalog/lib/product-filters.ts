import { PRODUCT_SORTS, type ProductQuery, type ProductSort } from "@/types/catalog";

export const PRODUCTS_PAGE_SIZE = 12;
export const DEFAULT_SORT: ProductSort = "newest";
export const SEARCH_MAX_LENGTH = 100;

/** Mirrors the backend slug rule, so a hand-edited URL never turns into a 422. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

export const SORT_OPTIONS: { value: ProductSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "popularity", label: "Best sellers" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

/** Filter state kept in the URL (`?search=&category=&brand=&sort=&page=`), so results are shareable. */
export interface ProductFilters {
  search: string;
  category: string | null;
  brand: string | null;
  sort: ProductSort;
  page: number;
}

/** Fixed filters of a listing, e.g. the brand of a brand store. URL filters take precedence. */
export interface ProductScope {
  category?: string;
  brand?: string;
}

interface ReadableParams {
  get(name: string): string | null;
}

function readSlug(value: string | null): string | null {
  const slug = value?.trim();
  return slug && SLUG_PATTERN.test(slug) ? slug : null;
}

function readSort(value: string | null): ProductSort {
  return PRODUCT_SORTS.find((sort) => sort === value) ?? DEFAULT_SORT;
}

function readPage(value: string | null): number {
  const page = Number.parseInt(value ?? "", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

export function parseProductFilters(params: ReadableParams): ProductFilters {
  return {
    search: (params.get("search") ?? "").trim().slice(0, SEARCH_MAX_LENGTH),
    category: readSlug(params.get("category")),
    brand: readSlug(params.get("brand")),
    sort: readSort(params.get("sort")),
    page: readPage(params.get("page")),
  };
}

export function buildProductQuery(filters: ProductFilters, scope: ProductScope = {}, limit = PRODUCTS_PAGE_SIZE): ProductQuery {
  const query: ProductQuery = { page: filters.page, limit, sort: filters.sort };
  const category = filters.category ?? scope.category;
  const brand = filters.brand ?? scope.brand;
  if (filters.search) query.search = filters.search;
  if (category) query.category = category;
  if (brand) query.brand = brand;
  return query;
}

/**
 * Applies a patch to the current query string. Any change other than the page itself starts
 * again from page 1, and defaults are omitted to keep URLs short.
 */
export function patchFilterParams(current: string, patch: Partial<ProductFilters>): string {
  const params = new URLSearchParams(current);
  const set = (key: string, value: string | null | undefined) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };

  if ("search" in patch) set("search", patch.search?.trim().slice(0, SEARCH_MAX_LENGTH));
  if ("category" in patch) set("category", patch.category);
  if ("brand" in patch) set("brand", patch.brand);
  if ("sort" in patch) set("sort", patch.sort === DEFAULT_SORT ? null : patch.sort);

  if ("page" in patch) set("page", patch.page && patch.page > 1 ? String(patch.page) : null);
  else params.delete("page");

  return params.toString();
}

export function hasActiveFilters(filters: ProductFilters): boolean {
  return Boolean(filters.search || filters.category || filters.brand || filters.sort !== DEFAULT_SORT);
}

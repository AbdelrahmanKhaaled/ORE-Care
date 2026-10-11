import { publicEnv } from "@/lib/env";
import type { BrandDetail, CategoryDetail, ProductDetail } from "@/types/catalog";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const METADATA_REVALIDATE_SECONDS = 300;
const METADATA_TIMEOUT_MS = 3_000;

/** Server-side lookup for page metadata only; the page itself loads through React Query. Never throws. */
async function fetchPublic<TData>(path: string): Promise<TData | null> {
  try {
    const response = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: METADATA_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("data" in body)) return null;
    return (body as { data: TData }).data;
  } catch {
    return null;
  }
}

export function fetchCategoryMeta(slug: string) {
  return SLUG_PATTERN.test(slug) ? fetchPublic<CategoryDetail>(`/catalog/categories/${slug}`) : Promise.resolve(null);
}

export function fetchBrandMeta(slug: string) {
  return SLUG_PATTERN.test(slug) ? fetchPublic<BrandDetail>(`/catalog/brands/${slug}`) : Promise.resolve(null);
}

export function fetchProductMeta(slug: string) {
  return SLUG_PATTERN.test(slug) ? fetchPublic<ProductDetail>(`/catalog/products/${slug}`) : Promise.resolve(null);
}

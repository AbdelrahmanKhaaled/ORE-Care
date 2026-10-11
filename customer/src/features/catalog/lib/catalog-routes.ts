import type { ProductSort } from "@/types/catalog";

export const categoryHref = (slug: string) => `/categories/${slug}`;
export const brandHref = (slug: string) => `/brands/${slug}`;
export const productHref = (slug: string) => `/products/${slug}`;

export function searchHref(params: { search?: string; sort?: ProductSort; category?: string; brand?: string } = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `/search?${qs}` : "/search";
}

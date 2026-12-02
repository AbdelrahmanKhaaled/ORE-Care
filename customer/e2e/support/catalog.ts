import type { APIRequestContext } from "@playwright/test";

/**
 * The catalog is owned by INBUCO ERP and imported by the ERP sync, so the e2e specs never rely on
 * fixed seeded slugs or sizes: they read the live public catalog and pick in-stock products from it.
 * Products have no variants; the cart, wishlist and orders all work with the product id.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export interface CatalogProduct {
  id: string;
  name: string;
  nameEn: string | null;
  slug: string;
  sku: string | null;
  price: number;
  inStock: boolean;
  availableQuantity: number;
  sizeValue: number | null;
  sizeUnit: string | null;
  brand: { name: string; slug: string } | null;
  categories: { name: string; slug: string }[];
}

/** The name the storefront shows: the English ERP name when there is one. */
export function displayName(product: Pick<CatalogProduct, "name" | "nameEn">): string {
  return product.nameEn?.trim() || product.name;
}

/**
 * In-stock products with at least `minQuantity` sellable units, in a stable order (by slug) so both
 * Playwright projects agree on which product is which. Fails clearly when the synced catalog is too small.
 */
export async function inStockProducts(request: APIRequestContext, count: number, minQuantity = 1): Promise<CatalogProduct[]> {
  const response = await request.get(`${API_URL}/catalog/products`, { params: { page: 1, limit: 100, sort: "newest" } });
  if (!response.ok()) throw new Error(`GET /catalog/products failed with ${response.status()}`);
  const body = (await response.json()) as { data: { items: CatalogProduct[] } };
  const products = body.data.items
    .filter((product) => product.inStock && product.availableQuantity >= minQuantity)
    .sort((a, b) => a.slug.localeCompare(b.slug));
  if (products.length < count) {
    throw new Error(`The e2e run needs ${count} in-stock products (≥ ${minQuantity} units) synced from INBUCO; found ${products.length}.`);
  }
  return products.slice(0, count);
}

/** The product a Playwright project works with, so parallel projects never compete for the same stock. */
export async function projectProduct(request: APIRequestContext, projectName: string, minQuantity = 1): Promise<CatalogProduct> {
  const [first, second] = await inStockProducts(request, 2, minQuantity);
  return projectName === "mobile" ? second! : first!;
}

export async function catalogProduct(request: APIRequestContext, slug: string): Promise<CatalogProduct> {
  const response = await request.get(`${API_URL}/catalog/products/${slug}`);
  if (!response.ok()) throw new Error(`GET /catalog/products/${slug} failed with ${response.status()}`);
  return ((await response.json()) as { data: CatalogProduct }).data;
}

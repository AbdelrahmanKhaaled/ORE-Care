import { isApiError } from "@/types/api-error";
import type { ProductDetail, ProductImage, ProductQuery, ProductVariant, SizeUnit } from "@/types/catalog";

/** Backend per-line cart limit (`MAX_CART_ITEM_QUANTITY`). */
export const MAX_QUANTITY_PER_LINE = 99;
export const RELATED_PRODUCTS_SIZE = 4;

const UNIT_LABELS: Record<SizeUnit, string> = { ML: "ml", G: "g", OZ: "oz", PCS: "pcs" };
const sizeFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

/** "30 ml", "1.7 oz"; variants without a size fall back to their position so options stay distinct. */
export function variantLabel(variant: Pick<ProductVariant, "sizeValue" | "sizeUnit">, index = 0): string {
  if (variant.sizeValue !== null && variant.sizeUnit) {
    return `${sizeFormatter.format(variant.sizeValue)} ${UNIT_LABELS[variant.sizeUnit]}`;
  }
  return index === 0 ? "Standard" : `Option ${index + 1}`;
}

export function isPurchasable(variant: ProductVariant): boolean {
  return variant.isActive && variant.stockStatus !== "OUT_OF_STOCK" && variant.availableQuantity > 0;
}

export function isProductAvailable(product: ProductDetail): boolean {
  return product.variants.some(isPurchasable);
}

/**
 * A single size is the only possible choice, so it is preselected. With several sizes the
 * customer picks one: nothing is chosen for them.
 */
export function initialVariantId(product: ProductDetail): string | null {
  return product.variants.length === 1 ? (product.variants[0]?.id ?? null) : null;
}

/** Price shown before a size is chosen: the cheapest size, flagged so it reads "From …". */
export function priceSummary(product: ProductDetail, selected: ProductVariant | null) {
  if (selected) return { price: selected.price, compareAtPrice: selected.compareAtPrice, from: false };
  const cheapest = [...product.variants].sort((a, b) => a.price - b.price)[0];
  if (!cheapest) return null;
  const distinctPrices = new Set(product.variants.map((variant) => variant.price)).size;
  return { price: cheapest.price, compareAtPrice: cheapest.compareAtPrice, from: distinctPrices > 1 };
}

export function maxQuantityFor(variant: ProductVariant | null): number {
  if (!variant || !isPurchasable(variant)) return 1;
  return Math.max(1, Math.min(variant.availableQuantity, MAX_QUANTITY_PER_LINE));
}

export function clampQuantity(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(Math.max(1, Math.trunc(value)), Math.max(1, max));
}

/** Primary image first, then the admin's order; mirrors how listings choose the cover. */
export function orderedImages(images: ProductImage[]): ProductImage[] {
  return [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder);
}

/**
 * There is no recommendation endpoint, so related products come from the same catalog listing:
 * best sellers in the product's first category, or from its brand when it has no category.
 * One extra item is requested because the current product is filtered out.
 */
export function relatedProductsQuery(product: Pick<ProductDetail, "categories" | "brand">): ProductQuery {
  const category = product.categories[0]?.slug;
  return {
    page: 1,
    limit: RELATED_PRODUCTS_SIZE + 1,
    sort: "popularity",
    ...(category ? { category } : { brand: product.brand.slug }),
  };
}

/** Units still available when the backend rejects an add with 409 Insufficient stock. */
export function insufficientStock(error: unknown): { available: number } | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = error.details;
  if (typeof details === "object" && details !== null && "available" in details && typeof details.available === "number") {
    return { available: details.available };
  }
  return { available: 0 };
}

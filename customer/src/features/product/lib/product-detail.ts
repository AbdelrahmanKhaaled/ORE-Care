import { isApiError } from "@/types/api-error";
import type { ProductAvailability, ProductDetail, ProductImage, ProductQuery, SizeUnit } from "@/types/catalog";

/** Backend per-line cart limit (`MAX_CART_ITEM_QUANTITY`). */
export const MAX_QUANTITY_PER_LINE = 99;
export const RELATED_PRODUCTS_SIZE = 4;

const UNIT_LABELS: Record<SizeUnit, string> = { ML: "ml", G: "g", OZ: "oz", PCS: "pcs" };
const sizeFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

/** "30 ml", "1.7 oz"; null when INBUCO sent no size. */
export function sizeLabel(size: { sizeValue: number | null; sizeUnit: SizeUnit | string | null }): string | null {
  if (size.sizeValue === null || !size.sizeUnit) return null;
  const unit = UNIT_LABELS[size.sizeUnit as SizeUnit] ?? size.sizeUnit.toLowerCase();
  return `${sizeFormatter.format(size.sizeValue)} ${unit}`;
}

/** A product can be added to the cart only while it has sellable stock. */
export function isPurchasable(product: ProductAvailability): boolean {
  return product.inStock && product.availableQuantity > 0;
}

/** Highest quantity a customer can pick: sellable stock, never above the per-line limit. */
export function maxQuantityFor(product: ProductAvailability): number {
  if (!isPurchasable(product)) return 1;
  return Math.max(1, Math.min(product.availableQuantity, MAX_QUANTITY_PER_LINE));
}

export function clampQuantity(value: number, max: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(Math.max(1, Math.trunc(value)), Math.max(1, max));
}

/** Primary image first, then the ERP order; mirrors how listings choose the cover. */
export function orderedImages(images: ProductImage[]): ProductImage[] {
  return [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder);
}

/**
 * Related products come from the same catalog listing: best sellers in the product's first
 * category, or from its brand when it has no category (or nothing narrower when it has neither).
 * One extra item is requested because the current product is filtered out.
 */
export function relatedProductsQuery(product: Pick<ProductDetail, "categories" | "brand">): ProductQuery {
  const category = product.categories[0]?.slug;
  const brand = product.brand?.slug;
  return {
    page: 1,
    limit: RELATED_PRODUCTS_SIZE + 1,
    sort: "popularity",
    ...(category ? { category } : brand ? { brand } : {}),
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

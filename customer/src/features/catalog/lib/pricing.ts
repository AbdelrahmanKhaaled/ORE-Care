import type { ProductPricing } from "@/types/catalog";

type PriceFields = Pick<ProductPricing, "price" | "compareAtPrice"> & Partial<Pick<ProductPricing, "regularPrice" | "salePrice" | "onSale">>;

/**
 * The struck-through price to show next to `price`, or null when there is no saving.
 * Uses the ERP `compareAtPrice`; when only a lower `salePrice` is present (INBUCO does not send it yet),
 * the regular price is the comparison.
 */
export function effectiveCompareAtPrice(product: PriceFields): number | null {
  if (product.compareAtPrice != null && product.compareAtPrice > product.price) return product.compareAtPrice;
  const { regularPrice, salePrice } = product;
  const onSale = product.onSale || (salePrice != null && regularPrice != null && salePrice < regularPrice);
  if (onSale && regularPrice != null && regularPrice > product.price) return regularPrice;
  return null;
}

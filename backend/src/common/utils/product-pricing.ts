/**
 * Single pricing rule for products. Prices come only from INBUCO; nothing here generates a discount.
 * `salePrice` and `compareAtPrice` are optional ERP-provided fields (INBUCO currently sends only `price`).
 */
export interface ProductPricingInput {
  regularPrice: unknown;
  salePrice?: unknown | null;
  compareAtPrice?: unknown | null;
}

export interface ResolvedProductPricing {
  /** The unit price charged: the sale price when INBUCO provides a lower one, otherwise the regular price. */
  price: number;
  regularPrice: number;
  salePrice: number | null;
  /** The struck-through price shown next to `price`; null when there is nothing to compare against. */
  compareAtPrice: number | null;
  onSale: boolean;
}

const toNumber = (value: unknown): number | null =>
  value === null || value === undefined ? null : Number(String(value));

export function resolveProductPricing(product: ProductPricingInput): ResolvedProductPricing {
  const regularPrice = toNumber(product.regularPrice) ?? 0;
  const salePrice = toNumber(product.salePrice);
  const onSale = salePrice !== null && salePrice < regularPrice;
  const compareAt = toNumber(product.compareAtPrice);
  const price = onSale ? (salePrice as number) : regularPrice;
  return {
    price,
    regularPrice,
    salePrice: onSale ? salePrice : null,
    compareAtPrice: onSale ? (compareAt ?? regularPrice) : compareAt !== null && compareAt > price ? compareAt : null,
    onSale,
  };
}

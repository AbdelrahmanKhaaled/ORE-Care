export type WishlistAvailability = 'IN_STOCK' | 'OUT_OF_STOCK' | 'UNAVAILABLE';

export interface WishlistBrandSummary {
  id: string;
  name: string;
  slug: string;
}

export type WishlistStockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

/** A purchasable size, in the same shape as the catalog product detail's variants. */
export interface WishlistVariantResponse {
  id: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: string | null;
  price: number;
  compareAtPrice: number | null;
  isActive: boolean;
  stockStatus: WishlistStockStatus;
  /** On-hand stock capped at the per-line cart limit. */
  availableQuantity: number;
}

export interface WishlistItemResponse {
  productId: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  isFeatured: boolean;
  brand: WishlistBrandSummary;
  primaryImage: string | null;
  /** Lowest price among active variants, or null when the product has none. */
  minPrice: number | null;
  /** Compare-at price of that cheapest variant. */
  compareAtPrice: number | null;
  ratingAvg: number;
  ratingCount: number;
  hasMultipleVariants: boolean;
  /** Active sizes, cheapest first; empty when the product is no longer ACTIVE. */
  variants: WishlistVariantResponse[];
  /**
   * IN_STOCK: purchasable now. OUT_OF_STOCK: active but no stock on any active variant.
   * UNAVAILABLE: product is no longer ACTIVE or has no active variants.
   */
  availability: WishlistAvailability;
  addedAt: Date | string;
}

export interface WishlistResponse {
  items: WishlistItemResponse[];
  totalItems: number;
}

export interface AddWishlistItemInput {
  productId: string;
}

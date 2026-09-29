export type WishlistAvailability = 'IN_STOCK' | 'OUT_OF_STOCK' | 'UNAVAILABLE';

export interface WishlistBrandSummary {
  id: string;
  name: string;
  slug: string;
}

export interface WishlistItemResponse {
  productId: string;
  name: string;
  slug: string;
  brand: WishlistBrandSummary;
  primaryImage: string | null;
  /** Lowest price among active variants, or null when the product has none. */
  minPrice: number | null;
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

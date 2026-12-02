export type WishlistAvailability = 'IN_STOCK' | 'OUT_OF_STOCK' | 'UNAVAILABLE';

export interface WishlistBrandSummary {
  id: string;
  name: string;
  slug: string;
}

export type WishlistStockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface WishlistItemResponse {
  productId: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  shortDescription: string | null;
  isFeatured: boolean;
  sku: string | null;
  /** Null when INBUCO sent no brand for the product. */
  brand: WishlistBrandSummary | null;
  primaryImage: string | null;
  sizeValue: number | null;
  sizeUnit: string | null;
  /** Current unit price (sale price when INBUCO provides a lower one, otherwise the regular price). */
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  ratingAvg: number;
  ratingCount: number;
  stockStatus: WishlistStockStatus;
  inStock: boolean;
  /** Sellable stock (ERP stock minus local reservations) capped at the per-line cart limit. */
  availableQuantity: number;
  /**
   * IN_STOCK: purchasable now. OUT_OF_STOCK: active but nothing sellable.
   * UNAVAILABLE: product is no longer ACTIVE.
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

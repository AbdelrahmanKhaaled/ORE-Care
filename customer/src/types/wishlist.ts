import type { ProductRef, SizeUnit, StockStatus } from "@/types/catalog";

export type WishlistAvailability = "IN_STOCK" | "OUT_OF_STOCK" | "UNAVAILABLE";

/** Backend `WishlistItemResponse`: product-level ERP pricing and stock (products have no variants). */
export interface WishlistItem {
  productId: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  isFeatured: boolean;
  sku: string | null;
  /** Null when INBUCO sent no brand. */
  brand: ProductRef | null;
  primaryImage: string | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  /** Current unit price: the sale price when INBUCO provides a lower one, otherwise the regular price. */
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  ratingAvg: number;
  ratingCount: number;
  stockStatus: StockStatus;
  inStock: boolean;
  /** Sellable stock capped at the per-line cart limit; 0 for inactive products. */
  availableQuantity: number;
  /** IN_STOCK: purchasable now. OUT_OF_STOCK: active but nothing sellable. UNAVAILABLE: no longer sold. */
  availability: WishlistAvailability;
  addedAt: string;
}

export interface Wishlist {
  items: WishlistItem[];
  totalItems: number;
}

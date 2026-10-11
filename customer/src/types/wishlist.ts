import type { ProductRef, ProductVariant } from "@/types/catalog";

export type WishlistAvailability = "IN_STOCK" | "OUT_OF_STOCK" | "UNAVAILABLE";

/** Backend `WishlistItemResponse`. */
export interface WishlistItem {
  productId: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  isFeatured: boolean;
  brand: ProductRef;
  primaryImage: string | null;
  /** Price of the cheapest active size. */
  minPrice: number | null;
  /** Compare-at price of that same size. */
  compareAtPrice: number | null;
  ratingAvg: number;
  ratingCount: number;
  hasMultipleVariants: boolean;
  /** Active sizes, cheapest first; empty once the product is no longer sold. */
  variants: ProductVariant[];
  availability: WishlistAvailability;
  addedAt: string;
}

export interface Wishlist {
  items: WishlistItem[];
  totalItems: number;
}

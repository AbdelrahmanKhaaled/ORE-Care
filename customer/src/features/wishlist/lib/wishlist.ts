import { insufficientStock } from "@/features/product/lib/product-detail";
import { errorMessage, isApiError } from "@/types/api-error";
import type { ProductListItem } from "@/types/catalog";
import type { WishlistItem } from "@/types/wishlist";

/** Wishlist rows rendered with the shared `ProductCard`. */
export function toProductListItem(item: WishlistItem): ProductListItem {
  return {
    id: item.productId,
    name: item.name,
    nameAr: null,
    nameEn: null,
    slug: item.slug,
    sku: item.sku,
    barcode: null,
    shortDescription: item.shortDescription,
    price: item.price,
    regularPrice: item.regularPrice,
    salePrice: item.salePrice,
    compareAtPrice: item.compareAtPrice,
    onSale: item.onSale,
    currency: item.currency,
    sizeValue: item.sizeValue,
    sizeUnit: item.sizeUnit,
    // An UNAVAILABLE (no longer ACTIVE) product can never be added, whatever stock it reports.
    inStock: item.availability === "IN_STOCK" && item.inStock,
    availableQuantity: item.availability === "IN_STOCK" ? item.availableQuantity : 0,
    ratingAvg: item.ratingAvg,
    ratingCount: item.ratingCount,
    isFeatured: item.isFeatured,
    brand: item.brand,
    categories: [],
    primaryImage: item.primaryImage,
  };
}

/**
 * Rows the server has confirmed. A heart tapped elsewhere adds a placeholder row optimistically
 * until the server answers; it has no product details yet, so it is not shown here.
 */
export function confirmedItems(items: WishlistItem[]): WishlistItem[] {
  return items.filter((item) => typeof item.slug === "string" && item.slug.length > 0);
}

/** What went wrong adding a product to the cart, and whether stock should be reloaded. */
export function addToCartProblem(error: unknown): { message: string; refresh: boolean } {
  const stock = insufficientStock(error);
  if (stock) {
    return {
      message: stock.available > 0 ? `Only ${stock.available} of this product are in stock, including any already in your cart.` : "This product has just sold out.",
      refresh: true,
    };
  }
  if (isApiError(error) && error.status === 404) return { message: "This product is no longer available.", refresh: true };
  return { message: errorMessage(error, "We couldn't add this to your cart. Please try again."), refresh: false };
}

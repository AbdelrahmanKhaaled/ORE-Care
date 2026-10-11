import { api, unwrap } from "@/services/api";
import type { Wishlist } from "@/types/wishlist";

/** `GET /wishlist` */
export async function getWishlist(): Promise<Wishlist> {
  const response = await api.get("/wishlist");
  return unwrap<Wishlist>(response.data);
}

/** `POST /wishlist/items`; returns the updated wishlist. */
export async function addToWishlist(productId: string): Promise<Wishlist> {
  const response = await api.post("/wishlist/items", { productId });
  return unwrap<Wishlist>(response.data);
}

/** `DELETE /wishlist/items/:productId`; returns the updated wishlist. */
export async function removeFromWishlist(productId: string): Promise<Wishlist> {
  const response = await api.delete(`/wishlist/items/${encodeURIComponent(productId)}`);
  return unwrap<Wishlist>(response.data);
}

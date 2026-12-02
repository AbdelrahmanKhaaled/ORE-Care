import { api, unwrap } from "@/services/api";
import type { Cart } from "@/types/cart";

/** `GET /cart`; the backend creates an empty cart on first access. */
export async function getCart(): Promise<Cart> {
  const response = await api.get("/cart");
  return unwrap<Cart>(response.data);
}

/** `POST /cart/items`; adds to the existing line for the product and returns the updated cart. */
export async function addCartItem(input: { productId: string; quantity: number }): Promise<Cart> {
  const response = await api.post("/cart/items", input);
  return unwrap<Cart>(response.data);
}

/** `PATCH /cart/items/:id`; sets the line quantity (checked against stock) and returns the updated cart. */
export async function updateCartItem(itemId: string, quantity: number): Promise<Cart> {
  const response = await api.patch(`/cart/items/${encodeURIComponent(itemId)}`, { quantity });
  return unwrap<Cart>(response.data);
}

/** `DELETE /cart/items/:id`. */
export async function removeCartItem(itemId: string): Promise<Cart> {
  const response = await api.delete(`/cart/items/${encodeURIComponent(itemId)}`);
  return unwrap<Cart>(response.data);
}

/** `POST /cart/coupon`; validates the code against the cart server-side and returns the repriced cart. */
export async function applyCoupon(code: string): Promise<Cart> {
  const response = await api.post("/cart/coupon", { code });
  return unwrap<Cart>(response.data);
}

/** `DELETE /cart/coupon`. */
export async function removeCoupon(): Promise<Cart> {
  const response = await api.delete("/cart/coupon");
  return unwrap<Cart>(response.data);
}

/** `DELETE /cart/clear`. */
export async function clearCart(): Promise<Cart> {
  const response = await api.delete("/cart/clear");
  return unwrap<Cart>(response.data);
}

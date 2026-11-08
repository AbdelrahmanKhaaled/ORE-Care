import { api, unwrap } from "@/services/api";
import type {
  OrderDetail,
  OrderPage,
  OrderPreview,
  OrderReviewInput,
  OrderScope,
  PlaceOrderInput,
  ReorderResult,
} from "@/types/order";

/** `POST /orders/preview`: prices the current cart for an address, with any points applied, without placing the order. */
export async function previewOrder(addressId: string | undefined, loyaltyPoints = 0, fulfillmentType: "DELIVERY" | "PICKUP" = "DELIVERY"): Promise<OrderPreview> {
  const response = await api.post("/orders/preview", { addressId, fulfillmentType, ...(loyaltyPoints > 0 && { loyaltyPoints }) });
  return unwrap<OrderPreview>(response.data);
}

/** `POST /orders`: places a cash-on-delivery order from the current cart. */
export async function placeOrder(input: PlaceOrderInput): Promise<OrderDetail> {
  const response = await api.post("/orders", input);
  return unwrap<OrderDetail>(response.data);
}

/** `GET /orders?scope=&page=&limit=`: the signed-in customer's own orders, newest first. */
export async function getOrders(params: { scope: OrderScope; page: number; limit: number }): Promise<OrderPage> {
  const response = await api.get("/orders", { params });
  return unwrap<OrderPage>(response.data);
}

/** `GET /orders/:id` */
export async function getOrder(id: string): Promise<OrderDetail> {
  const response = await api.get(`/orders/${encodeURIComponent(id)}`);
  return unwrap<OrderDetail>(response.data);
}

/** `DELETE /orders/:id`: cancels the customer's own PENDING order. */
export async function cancelOrder(id: string): Promise<OrderDetail> {
  const response = await api.delete(`/orders/${encodeURIComponent(id)}`);
  return unwrap<OrderDetail>(response.data);
}

/** `POST /orders/:id/review`: rates each product of a delivered order, once per order. */
export async function reviewOrder(id: string, input: OrderReviewInput): Promise<OrderDetail> {
  const response = await api.post(`/orders/${encodeURIComponent(id)}/review`, input);
  return unwrap<OrderDetail>(response.data);
}

/** `POST /orders/:id/reorder`: puts the order's products back in the cart at today's prices. */
export async function reorder(id: string): Promise<ReorderResult> {
  const response = await api.post(`/orders/${encodeURIComponent(id)}/reorder`);
  return unwrap<ReorderResult>(response.data);
}

export async function requestReturn(id: string, reason: string): Promise<void> {
  await api.post(`/orders/${encodeURIComponent(id)}/returns`, { reason });
}

export async function confirmReceipt(id: string): Promise<void> {
  await api.post(`/orders/${encodeURIComponent(id)}/received`);
}

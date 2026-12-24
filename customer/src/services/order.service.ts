import { api, unwrap } from "@/services/api";
import type {
  CreateRefundRequestInput,
  OrderDetail,
  OrderPage,
  OrderPreview,
  OrderReviewInput,
  OrderScope,
  PlaceOrderInput,
  RefundPayoutInput,
  RefundRequest,
  RefundRequestList,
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

/** `GET /orders/:id/refund-requests`: what can still be refunded and the order's refund requests. */
export async function getRefundRequests(orderId: string): Promise<RefundRequestList> {
  const response = await api.get(`/orders/${encodeURIComponent(orderId)}/refund-requests`);
  return unwrap<RefundRequestList>(response.data);
}

/** `POST /orders/:id/refund-requests`. The same `idempotencyKey` is replayed safely by the server. */
export async function createRefundRequest(orderId: string, input: CreateRefundRequestInput, idempotencyKey: string): Promise<RefundRequest> {
  const response = await api.post(`/orders/${encodeURIComponent(orderId)}/refund-requests`, input, { headers: { "Idempotency-Key": idempotencyKey } });
  return unwrap<RefundRequest>(response.data);
}

/** `PUT /orders/:id/refund-requests/:requestId/payout`: the destination is stored masked and never returned. */
export async function saveRefundPayout(orderId: string, requestId: string, input: RefundPayoutInput): Promise<RefundRequest> {
  const response = await api.put(`/orders/${encodeURIComponent(orderId)}/refund-requests/${encodeURIComponent(requestId)}/payout`, input);
  return unwrap<RefundRequest>(response.data);
}

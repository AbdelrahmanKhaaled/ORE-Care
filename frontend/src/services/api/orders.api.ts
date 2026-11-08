import { get, patch, put } from "./client";
import type {
  AdminOrdersResponse,
  OrderDetail,
  OrderStatus,
} from "@/types/admin";

export interface OrderListQuery {
  fulfillmentType?: "DELIVERY" | "PICKUP";
  page?: number;
  limit?: number;
  /** Order number, customer name or customer phone. */
  search?: string;
  status?: OrderStatus;
  /** ISO date-time bounds on the placed date. */
  from?: string;
  to?: string;
}

/** CANCELLED is only accepted while the order is PENDING; the rest follow the delivery flow. */
export type AdminOrderTransition = "CONFIRMED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "READY_FOR_PICKUP" | "PICKED_UP";

export interface UpdateOrderStatusInput {
  status: AdminOrderTransition;
  note?: string;
}

export async function getOrders(query?: OrderListQuery): Promise<AdminOrdersResponse> {
  return get<AdminOrdersResponse>("/admin/orders", query as Record<string, unknown>);
}

export async function getOrderById(id: string): Promise<OrderDetail> {
  return get<OrderDetail>(`/admin/orders/${id}`);
}

export async function updateOrderStatus(id: string, input: UpdateOrderStatusInput): Promise<OrderDetail> {
  return patch<OrderDetail>(`/admin/orders/${id}/status`, input);
}

export function getPickupBranches() {
  return get<Array<{ id: string; name: string; addressLine: string }>>("/orders/admin/pickup-branches");
}
export function savePickup(id: string, branchId: string, estimatedReadyAt?: string) {
  return put<OrderDetail>(`/orders/${id}/pickup`, { branchId, estimatedReadyAt });
}

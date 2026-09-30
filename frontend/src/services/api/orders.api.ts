import { get, patch } from "./client";
import type {
  AdminOrdersResponse,
  OrderDetail,
  OrderStatus,
} from "@/types/admin";

export interface OrderListQuery {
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
export type AdminOrderTransition = "CONFIRMED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";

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

import type { AdminOrderTransition } from "@/services/api/orders.api";
import type { OrderStatus } from "@/types/admin";

/** Delivery statuses the admin dashboard works with (pickup statuses are not used by the storefront). */
export type ManagedOrderStatus = Extract<
  OrderStatus,
  "PENDING" | "CONFIRMED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "READY_FOR_PICKUP" | "PICKED_UP"
>;

export interface OrderFilterValues {
  search: string;
  status: ManagedOrderStatus | "";
  /** `yyyy-mm-dd` from the date inputs; empty when unset. */
  from: string;
  to: string;
}

export type OrderActionPermission = "orders.update" | "orders.cancel";

export interface OrderStatusAction {
  target: AdminOrderTransition;
  label: string;
  confirmTitle: string;
  confirmDescription: string;
  confirmLabel: string;
  permission: OrderActionPermission;
  tone: "primary" | "violet" | "danger";
}

import type { OrderStatus, PaymentMethod, PaymentStatus } from "@/types/admin";
import type { ManagedOrderStatus, OrderStatusAction } from "../types/order.types";

export const MANAGED_ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
  "READY_FOR_PICKUP",
  "PICKED_UP",
] as const satisfies readonly ManagedOrderStatus[];

/** The happy path shown in the progress tracker. */
export const ORDER_FLOW: readonly OrderStatus[] = ["PENDING", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

const NEXT_STEP: Partial<Record<OrderStatus, OrderStatusAction>> = {
  PENDING: {
    target: "CONFIRMED",
    label: "Confirm order",
    confirmTitle: "Confirm this order?",
    confirmDescription: "Stock is reserved for every item now. ERP must accept the order before local stock is deducted.",
    confirmLabel: "Confirm order",
    permission: "orders.update",
    tone: "primary",
  },
  CONFIRMED: {
    target: "PREPARING",
    label: "Start preparing",
    confirmTitle: "Move to preparing?",
    confirmDescription: "The order will be marked as being packed for delivery.",
    confirmLabel: "Start preparing",
    permission: "orders.update",
    tone: "primary",
  },
  PREPARING: {
    target: "OUT_FOR_DELIVERY",
    label: "Out for delivery",
    confirmTitle: "Hand over to delivery?",
    confirmDescription: "The order will be marked as dispatched with the courier.",
    confirmLabel: "Mark out for delivery",
    permission: "orders.update",
    tone: "violet",
  },
  OUT_FOR_DELIVERY: {
    target: "DELIVERED",
    label: "Mark delivered",
    confirmTitle: "Mark as delivered?",
    confirmDescription: "The order is completed and its cash-on-delivery payment is recorded as paid.",
    confirmLabel: "Mark delivered",
    permission: "orders.update",
    tone: "primary",
  },
};

const CANCEL_ACTION: OrderStatusAction = {
  target: "CANCELLED",
  label: "Cancel order",
  confirmTitle: "Cancel this order?",
  confirmDescription: "The customer's order and its pending payment are cancelled. This cannot be undone.",
  confirmLabel: "Cancel order",
  permission: "orders.cancel",
  tone: "danger",
};

/** Cancelling an order INBUCO already confirmed: INBUCO is asked first; the order is cancelled only if INBUCO accepts. */
const ERP_CANCEL_ACTION: OrderStatusAction = {
  ...CANCEL_ACTION,
  confirmDescription: "INBUCO is asked to cancel the order first. It is cancelled here only when INBUCO accepts; the pending payment, loyalty points, coupon and stock reservation are then released. This cannot be undone.",
};

/**
 * Backend rules: PENDING orders can be cancelled; CONFIRMED and PREPARING orders (already with INBUCO) are cancelled
 * through INBUCO; later statuses advance one step at a time and cannot be cancelled.
 */
export function getOrderActions(status: OrderStatus, fulfillmentType?: "DELIVERY" | "PICKUP"): OrderStatusAction[] {
  const next: OrderStatusAction | undefined = fulfillmentType === "PICKUP" && status === "PREPARING"
    ? { ...NEXT_STEP.PREPARING!, target: "READY_FOR_PICKUP", label: "Ready for pickup", confirmTitle: "Ready for pickup?", confirmLabel: "Mark ready", confirmDescription: "The customer may collect the order from the selected branch." }
    : fulfillmentType === "PICKUP" && status === "READY_FOR_PICKUP"
      ? { ...NEXT_STEP.OUT_FOR_DELIVERY!, target: "PICKED_UP", label: "Mark collected", confirmTitle: "Customer collected the order?", confirmLabel: "Mark collected", confirmDescription: "Records collection and cash payment at the branch." }
      : NEXT_STEP[status];
  const actions = next ? [next] : [];
  if (status === "PENDING") actions.push(CANCEL_ACTION);
  if (status === "CONFIRMED" || status === "PREPARING") actions.push(ERP_CANCEL_ACTION);
  return actions;
}

export function getNextOrderAction(status: OrderStatus): OrderStatusAction | null {
  return NEXT_STEP[status] ?? null;
}

export function isFinalOrderStatus(status: OrderStatus): boolean {
  return status === "DELIVERED" || status === "PICKED_UP" || status === "CANCELLED";
}

/** Index in `ORDER_FLOW`, or -1 for statuses outside the delivery path. */
export function orderFlowIndex(status: OrderStatus): number {
  return ORDER_FLOW.indexOf(status);
}

const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH_ON_DELIVERY: "Cash on delivery",
};

export function paymentMethodLabel(method: PaymentMethod | null | undefined): string {
  return method ? PAYMENT_METHOD_LABEL[method] ?? method : "—";
}

const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: "Awaiting payment",
  PAID: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
};

export function paymentStatusLabel(status: PaymentStatus | null | undefined): string {
  return status ? PAYMENT_STATUS_LABEL[status] ?? status : "No payment";
}

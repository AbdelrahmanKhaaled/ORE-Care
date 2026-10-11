import type { BadgeProps } from "@/components/ui/badge";
import { formatCount } from "@/lib/format";
import { isApiError } from "@/types/api-error";
import type { OrderDetail, OrderScope, OrderStatus, OrderStatusHistoryEntry, PaymentStatus, ReorderResult } from "@/types/order";

/** Finished orders, which can be bought again with one tap. */
export const REORDERABLE_STATUSES: readonly OrderStatus[] = ["DELIVERED", "PICKED_UP", "CANCELLED"];

export const ORDERS_PATH = "/orders";
export const ORDERS_PAGE_SIZE = 10;
export const orderPath = (id: string) => `${ORDERS_PATH}/${encodeURIComponent(id)}`;
export const REVIEW_COMMENT_MIN = 3;
export const REVIEW_COMMENT_MAX = 2000;

export const SCOPE_LABELS: Record<OrderScope, string> = { current: "Current orders", past: "Previous orders" };

export function scopeFromParam(value: string | string[] | undefined): OrderScope {
  return value === "past" ? "past" : "current";
}

type Tone = NonNullable<BadgeProps["tone"]>;

/** Every `OrderStatus` the backend can return, worded for customers. */
export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: Tone; headline: string }> = {
  PENDING: { label: "Pending", tone: "warning", headline: "We've received your order" },
  CONFIRMED: { label: "Confirmed", tone: "info", headline: "Your order is confirmed" },
  PREPARING: { label: "Preparing", tone: "warning", headline: "Your order is being prepared" },
  READY_FOR_PICKUP: { label: "Ready for pickup", tone: "info", headline: "Your order is ready for pickup" },
  OUT_FOR_DELIVERY: { label: "Out for delivery", tone: "info", headline: "Your order is on the way" },
  DELIVERED: { label: "Delivered", tone: "success", headline: "Your order was delivered" },
  PICKED_UP: { label: "Picked up", tone: "success", headline: "You picked up your order" },
  CANCELLED: { label: "Cancelled", tone: "danger", headline: "This order was cancelled" },
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: "Due on delivery",
  PAID: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
};

export const RATING_LABELS: Record<number, string> = { 1: "Poor", 2: "Fair", 3: "Good", 4: "Very good", 5: "Excellent" };

/** The fulfillment lifecycles the backend moves orders through (`orders.service.ts`). */
const LIFECYCLES: Record<OrderDetail["fulfillmentType"], OrderStatus[]> = {
  DELIVERY: ["PENDING", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  PICKUP: ["PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"],
};

export type StepState = "complete" | "current" | "upcoming";

export interface TrackerStep {
  status: OrderStatus;
  label: string;
  state: StepState;
  /** When the order entered this status, from the status history. */
  reachedAt: string | null;
}

export interface Tracker {
  steps: TrackerStep[];
  cancelled: { at: string | null; reason: string | null } | null;
}

function reachedAt(history: OrderStatusHistoryEntry[], status: OrderStatus): string | null {
  return history.find((entry) => entry.toStatus === status)?.createdAt ?? null;
}

/**
 * Progress built only from the order's real status and history. A cancelled order shows the
 * steps it actually reached, then the cancellation; nothing after it is implied.
 */
export function buildTracker(order: Pick<OrderDetail, "status" | "fulfillmentType" | "statusHistory" | "cancelledAt" | "cancelReason">): Tracker {
  const lifecycle = LIFECYCLES[order.fulfillmentType];
  const history = order.statusHistory;

  if (order.status === "CANCELLED") {
    const before = [...history].reverse().find((entry) => entry.toStatus === "CANCELLED")?.fromStatus ?? null;
    const lastIndex = before ? lifecycle.indexOf(before) : -1;
    const steps = lifecycle.slice(0, Math.max(lastIndex + 1, 0)).map<TrackerStep>((status) => ({
      status,
      label: ORDER_STATUS[status].label,
      state: "complete",
      reachedAt: reachedAt(history, status),
    }));
    return {
      steps,
      cancelled: { at: order.cancelledAt ?? reachedAt(history, "CANCELLED"), reason: order.cancelReason },
    };
  }

  const currentIndex = lifecycle.indexOf(order.status);
  const finished = currentIndex === lifecycle.length - 1;
  return {
    steps: lifecycle.map((status, index) => ({
      status,
      label: ORDER_STATUS[status].label,
      state: index < currentIndex || (finished && index === currentIndex) ? "complete" : index === currentIndex ? "current" : "upcoming",
      reachedAt: index <= currentIndex ? reachedAt(history, status) : null,
    })),
    cancelled: null,
  };
}

/** Newest first, for the history list. */
export function timeline(history: OrderStatusHistoryEntry[]): OrderStatusHistoryEntry[] {
  return [...history].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

const dateFormatter = new Intl.DateTimeFormat("en", { month: "long", day: "numeric", year: "numeric" });
const dateTimeFormatter = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "July 31, 2025" */
export function formatOrderDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateFormatter.format(date);
}

/** "Jul 31, 2025, 2:30 PM" */
export function formatOrderDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateTimeFormatter.format(date);
}

/** Toast after a reorder: what was added, what was skipped, and whether prices moved since the order. */
export function reorderSummary(result: ReorderResult): { title: string; description: string } {
  const skipped = result.items.filter((item) => item.addedQuantity === 0).length;
  const reduced = result.items.some((item) => item.status === "PARTIAL");
  const notes = [
    result.priceChangedCount > 0
      ? `${formatCount(result.priceChangedCount, "product")} changed price since this order; your cart uses today's prices.`
      : "Your cart uses today's prices.",
    skipped > 0 ? `${formatCount(skipped, "product")} ${skipped === 1 ? "isn't" : "aren't"} available right now.` : null,
    reduced ? "Some quantities were lowered to what's in stock." : null,
  ];
  return {
    title: skipped > 0 || reduced ? "Some products were added to your cart" : "Added to your cart",
    description: notes.filter(Boolean).join(" "),
  };
}

/** Friendly messages for cancel and rate failures (backend `orders.service.ts`). */
export function orderActionError(error: unknown, action: "cancel" | "review"): string {
  if (!isApiError(error)) {
    return "Something went wrong. Please check your connection and try again.";
  }
  switch (error.status) {
    case 0:
      return "We couldn't reach ORÈ CARE. Check your connection and try again.";
    case 400:
    case 422:
      return error.errors[0]?.message ?? "Some details are invalid. Please check and try again.";
    case 403:
      return action === "cancel" ? "You can't cancel this order." : "You can't rate this order.";
    case 404:
      return "We couldn't find this order. It may have been removed.";
    case 409:
      return action === "cancel"
        ? "This order can no longer be cancelled — it's already being processed."
        : /already rated/i.test(error.message)
          ? "You've already rated this order."
          : "You can rate this order once it has been delivered.";
    default:
      return action === "cancel"
        ? "We couldn't cancel your order right now. Please try again."
        : "We couldn't save your rating right now. Please try again.";
  }
}

import type { BadgeProps } from "@/components/ui/badge";
import { formatCount } from "@/lib/format";
import { isApiError } from "@/types/api-error";
import type {
  OrderDetail,
  OrderScope,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentStatus,
  PickupBranch,
  RefundRequest,
  RefundRequestStatus,
  ReorderResult,
} from "@/types/order";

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
  /** The customer-facing note entered with the transition into this status; null when there is none. */
  note: string | null;
}

export interface Tracker {
  steps: TrackerStep[];
  cancelled: { at: string | null; reason: string | null; note: string | null } | null;
}

/** A note worth showing: trimmed, and null for empty / whitespace-only values. */
export function visibleNote(note: string | null | undefined): string | null {
  const trimmed = typeof note === "string" ? note.trim() : "";
  return trimmed ? trimmed : null;
}

function entryFor(history: OrderStatusHistoryEntry[], status: OrderStatus): OrderStatusHistoryEntry | undefined {
  return history.find((entry) => entry.toStatus === status);
}

function reachedAt(history: OrderStatusHistoryEntry[], status: OrderStatus): string | null {
  return entryFor(history, status)?.createdAt ?? null;
}

/** Each status shows only the note stored with its own transition. */
function noteFor(history: OrderStatusHistoryEntry[], status: OrderStatus): string | null {
  return visibleNote(entryFor(history, status)?.note);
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
      note: noteFor(history, status),
    }));
    return {
      steps,
      cancelled: { at: order.cancelledAt ?? reachedAt(history, "CANCELLED"), reason: order.cancelReason, note: noteFor(history, "CANCELLED") },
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
      note: index <= currentIndex ? noteFor(history, status) : null,
    })),
    cancelled: null,
  };
}

/** Newest first, for the history list. Entries are never merged, so every note stays with its own status. */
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

/** Branch address for pickup panels: never invented, null when the backend has none. */
export function pickupAddress(pickup: { branch?: PickupBranch | null; branchAddress?: string | null }): string | null {
  const value = pickup.branch?.fullAddress || pickup.branch?.address || pickup.branchAddress || "";
  return value.trim() ? value.trim() : null;
}

export const REFUND_REASON_CODES: { value: "CHANGE_OF_MIND" | "DEFECTIVE" | "DAMAGED" | "WRONG_ITEM"; label: string }[] = [
  { value: "CHANGE_OF_MIND", label: "Changed my mind" },
  { value: "DEFECTIVE", label: "Defective product" },
  { value: "DAMAGED", label: "Damaged product" },
  { value: "WRONG_ITEM", label: "Wrong item received" },
];

export const REFUND_REASON_MIN = 3;
export const REFUND_REASON_MAX = 1000;

type RefundStatusInfo = { label: string; tone: Tone; description: string };

/** Customer wording per refund status. APPROVED is explicit that no money was sent yet. */
export function refundStatusInfo(request: Pick<RefundRequest, "status" | "moneyReturned">): RefundStatusInfo {
  const table: Record<RefundRequestStatus, RefundStatusInfo> = {
    REQUESTED: { label: "Under review", tone: "warning", description: "We're reviewing your refund request." },
    APPROVED: {
      label: "Approved - refund not sent yet",
      tone: "info",
      description: "Your refund was approved, but the money has not been returned to you yet.",
    },
    REJECTED: { label: "Declined", tone: "danger", description: "Your refund request was declined." },
    PROCESSING: { label: "Refund in progress", tone: "info", description: "We're sending your refund. It has not reached you yet." },
    REFUNDED: { label: "Refund sent", tone: "success", description: "Your refund was sent to you." },
    FAILED: { label: "Delayed - we will retry", tone: "warning", description: "Sending your refund was delayed. We will try again." },
    UNKNOWN: { label: "Being verified", tone: "warning", description: "We're verifying the status of your refund payment." },
  };
  if (request.status === "APPROVED" && request.moneyReturned) {
    return { label: "Refund sent", tone: "success", description: "Your refund was sent to you." };
  }
  return table[request.status];
}

/** Informational estimate only; the server computes the real amount (coupons and loyalty discounts apply). */
export function estimateRefund(items: { unitPrice: number }[], quantities: number[]): number {
  return items.reduce((sum, item, index) => sum + item.unitPrice * (quantities[index] ?? 0), 0);
}

const REFUND_CONFLICTS: Record<string, string> = {
  REFUND_QUANTITY_EXCEEDED: "One of the quantities is more than is still available to refund. Please lower it and try again.",
  REFUND_EXCEEDS_PAID: "This refund would be more than the amount you paid for the order.",
  REFUND_NOTHING_LEFT: "Everything in this order is already part of a refund request.",
  REFUND_RETURN_EXISTS: "This order already has a return request, so a refund can't be requested separately.",
  REFUND_PAYMENT_NOT_PAID: "This order's payment hasn't been completed, so it can't be refunded yet.",
  REFUND_ORDER_NOT_RECEIVED: "You can request a refund once the order is delivered or picked up.",
  IDEMPOTENCY_KEY_CONFLICT: "This request was already sent with different details. Please reload the page and try again.",
};

/** Friendly message for a failed refund request / payout call. */
export function refundActionError(error: unknown): string {
  if (!isApiError(error)) return "Something went wrong. Please check your connection and try again.";
  if (error.status === 0) return "We couldn't reach ORÈ CARE. Check your connection and try again.";
  if (error.status === 409) {
    const details = error.details as { reason?: unknown } | null | undefined;
    const reason = typeof details?.reason === "string" ? details.reason : error.code;
    return REFUND_CONFLICTS[reason] ?? "This refund request can't be completed right now. Please reload the page.";
  }
  if (error.status === 400 || error.status === 422) return error.errors[0]?.message ?? "Some details are invalid. Please check and try again.";
  if (error.status === 404) return "We couldn't find this order. It may have been removed.";
  return "We couldn't complete your refund request right now. Please try again.";
}

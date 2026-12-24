import { describe, expect, it } from "vitest";

import {
  ORDER_STATUS,
  buildTracker,
  orderActionError,
  orderPath,
  pickupAddress,
  refundActionError,
  refundStatusInfo,
  visibleNote,
  reorderSummary,
  scopeFromParam,
  timeline,
} from "@/features/orders/lib/orders";
import { orderDetail } from "@/test/checkout-fixtures";
import { ApiError } from "@/types/api-error";
import type { OrderStatus, OrderStatusHistoryEntry, ReorderItemResult, ReorderResult } from "@/types/order";

const ALL_STATUSES: OrderStatus[] = [
  "PENDING",
  "CONFIRMED",
  "PREPARING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "PICKED_UP",
  "CANCELLED",
];

function history(...statuses: OrderStatus[]): OrderStatusHistoryEntry[] {
  return statuses.map((status, index) => ({
    fromStatus: index === 0 ? null : (statuses[index - 1] as OrderStatus),
    toStatus: status,
    note: null,
    createdAt: new Date(Date.UTC(2026, 9, 3, 10 + index)).toISOString(),
  }));
}

const states = (tracker: ReturnType<typeof buildTracker>) => tracker.steps.map((step) => `${step.status}:${step.state}`);

describe("order status mapping", () => {
  it("labels every backend status", () => {
    for (const status of ALL_STATUSES) {
      expect(ORDER_STATUS[status].label.length).toBeGreaterThan(0);
      expect(ORDER_STATUS[status].headline.length).toBeGreaterThan(0);
    }
    expect(ORDER_STATUS.OUT_FOR_DELIVERY.label).toBe("Out for delivery");
    expect(ORDER_STATUS.CANCELLED.tone).toBe("danger");
    expect(ORDER_STATUS.DELIVERED.tone).toBe("success");
  });

  it("reads the tab from the URL, defaulting to current", () => {
    expect(scopeFromParam("past")).toBe("past");
    expect(scopeFromParam("current")).toBe("current");
    expect(scopeFromParam(undefined)).toBe("current");
    expect(scopeFromParam(["past"])).toBe("current");
    expect(scopeFromParam("anything")).toBe("current");
  });

  it("encodes order ids in links", () => {
    expect(orderPath("abc")).toBe("/orders/abc");
    expect(orderPath("a/b")).toBe("/orders/a%2Fb");
  });
});

describe("buildTracker", () => {
  it("marks a pending delivery order as the first current step", () => {
    const tracker = buildTracker(orderDetail());
    expect(states(tracker)).toEqual([
      "PENDING:current",
      "CONFIRMED:upcoming",
      "PREPARING:upcoming",
      "OUT_FOR_DELIVERY:upcoming",
      "DELIVERED:upcoming",
    ]);
    expect(tracker.steps[0]?.reachedAt).toBe("2026-10-03T10:00:00.000Z");
    expect(tracker.steps[1]?.reachedAt).toBeNull();
    expect(tracker.cancelled).toBeNull();
  });

  it("tracks a delivery order out for delivery with reached times", () => {
    const tracker = buildTracker(
      orderDetail({ status: "OUT_FOR_DELIVERY", statusHistory: history("PENDING", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY") }),
    );
    expect(states(tracker)).toEqual([
      "PENDING:complete",
      "CONFIRMED:complete",
      "PREPARING:complete",
      "OUT_FOR_DELIVERY:current",
      "DELIVERED:upcoming",
    ]);
    expect(tracker.steps[3]?.reachedAt).toBe("2026-10-03T13:00:00.000Z");
  });

  it("completes every step once delivered", () => {
    const tracker = buildTracker(
      orderDetail({ status: "DELIVERED", statusHistory: history("PENDING", "CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED") }),
    );
    expect(tracker.steps.every((step) => step.state === "complete")).toBe(true);
  });

  it("uses the pickup lifecycle for pickup orders", () => {
    const tracker = buildTracker(orderDetail({ fulfillmentType: "PICKUP", status: "READY_FOR_PICKUP" }));
    expect(tracker.steps.map((step) => step.status)).toEqual(["PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"]);
    expect(tracker.steps[3]?.state).toBe("current");
  });

  it("shows only the steps a cancelled order reached, then the cancellation", () => {
    const tracker = buildTracker(
      orderDetail({
        status: "CANCELLED",
        statusHistory: history("PENDING", "CONFIRMED", "CANCELLED"),
        cancelledAt: "2026-10-03T12:30:00.000Z",
        cancelReason: "Cancelled by customer",
      }),
    );
    expect(states(tracker)).toEqual(["PENDING:complete", "CONFIRMED:complete"]);
    expect(tracker.cancelled).toEqual({ at: "2026-10-03T12:30:00.000Z", reason: "Cancelled by customer", note: null });
  });

  it("falls back to the history time when cancelledAt is missing", () => {
    const tracker = buildTracker(orderDetail({ status: "CANCELLED", statusHistory: history("PENDING", "CANCELLED") }));
    expect(states(tracker)).toEqual(["PENDING:complete"]);
    expect(tracker.cancelled?.at).toBe("2026-10-03T11:00:00.000Z");
  });
});

describe("timeline", () => {
  it("lists status changes newest first without mutating the input", () => {
    const entries = history("PENDING", "CONFIRMED", "PREPARING");
    expect(timeline(entries).map((entry) => entry.toStatus)).toEqual(["PREPARING", "CONFIRMED", "PENDING"]);
    expect(entries[0]?.toStatus).toBe("PENDING");
  });
});

describe("orderActionError", () => {
  it("explains cancel failures", () => {
    expect(orderActionError(new ApiError("Order cannot be cancelled", 409), "cancel")).toMatch(/can no longer be cancelled/);
    expect(orderActionError(new ApiError("Forbidden", 403), "cancel")).toBe("You can't cancel this order.");
    expect(orderActionError(new ApiError("Order not found", 404), "cancel")).toMatch(/couldn't find this order/);
    expect(orderActionError(new ApiError("Network", 0), "cancel")).toMatch(/couldn't reach/);
    expect(orderActionError(new ApiError("Boom", 500), "cancel")).toMatch(/couldn't cancel/);
    expect(orderActionError(new Error("x"), "cancel")).toMatch(/Something went wrong/);
  });

  it("explains rating failures", () => {
    expect(orderActionError(new ApiError("You have already rated this order", 409), "review")).toBe("You've already rated this order.");
    expect(orderActionError(new ApiError("Only delivered orders can be rated", 409), "review")).toMatch(/once it has been delivered/);
    expect(
      orderActionError(new ApiError("Validation failed", 422, "VALIDATION_ERROR", [{ path: "body.rating", message: "Rating is required" }]), "review"),
    ).toBe("Rating is required");
    expect(orderActionError(new ApiError("Bad", 400), "review")).toMatch(/invalid/);
  });
});

describe("reorderSummary", () => {
  const item = (overrides: Partial<ReorderItemResult> = {}): ReorderItemResult => ({
    orderItemId: "oi-0",
    productName: "Hydrating Cleanser",
    sizeLabel: null,
    status: "ADDED",
    requestedQuantity: 1,
    addedQuantity: 1,
    previousUnitPrice: 100,
    currentUnitPrice: 100,
    ...overrides,
  });
  const result = (items: ReorderItemResult[], priceChangedCount = 0) => ({ cart: {}, items, priceChangedCount }) as unknown as ReorderResult;

  it("confirms a full reorder at today's prices", () => {
    expect(reorderSummary(result([item(), item({ orderItemId: "oi-1" })]))).toEqual({
      title: "Added to your cart",
      description: "Your cart uses today's prices.",
    });
  });

  it("counts price changes, skipped products and lowered quantities", () => {
    const summary = reorderSummary(
      result(
        [
          item({ currentUnitPrice: 120 }),
          item({ orderItemId: "oi-1", status: "PARTIAL", requestedQuantity: 3, addedQuantity: 1, currentUnitPrice: 90 }),
          item({ orderItemId: "oi-2", status: "UNAVAILABLE", addedQuantity: 0, currentUnitPrice: null }),
          item({ orderItemId: "oi-3", status: "OUT_OF_STOCK", addedQuantity: 0 }),
        ],
        2,
      ),
    );
    expect(summary.title).toBe("Some products were added to your cart");
    expect(summary.description).toBe(
      "2 products changed price since this order; your cart uses today's prices. 2 products aren't available right now. Some quantities were lowered to what's in stock.",
    );
  });
});

describe("status notes", () => {
  it("keeps every note on its own step, ignores empty ones and never overwrites earlier ones", () => {
    const entries = history("PENDING", "CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP");
    entries[1]!.note = "Confirmed";
    entries[2]!.note = "  ";
    entries[3]!.note = "Ask for Mona";
    const tracker = buildTracker(orderDetail({ status: "PICKED_UP", fulfillmentType: "PICKUP", statusHistory: entries }));
    expect(tracker.steps.map((step) => step.note)).toEqual([null, "Confirmed", null, "Ask for Mona", null]);
    expect(visibleNote(null)).toBeNull();
    expect(visibleNote(" hi ")).toBe("hi");
  });

  it("carries the cancellation note and the timeline stays newest first", () => {
    const entries = history("PENDING", "CONFIRMED", "CANCELLED");
    entries[2]!.note = "Out of stock";
    const tracker = buildTracker(orderDetail({ status: "CANCELLED", statusHistory: entries, cancelledAt: null, cancelReason: null }));
    expect(tracker.cancelled?.note).toBe("Out of stock");
    expect(timeline(entries).map((entry) => entry.toStatus)).toEqual(["CANCELLED", "CONFIRMED", "PENDING"]);
  });
});

describe("pickup address and refund helpers", () => {
  it("prefers fullAddress, then address, then branchAddress, never inventing one", () => {
    const branch = { id: "b", name: "B", address: "A", fullAddress: "Full", district: null, city: null, phone: null };
    expect(pickupAddress({ branch, branchAddress: "legacy" })).toBe("Full");
    expect(pickupAddress({ branch: { ...branch, fullAddress: null }, branchAddress: "legacy" })).toBe("A");
    expect(pickupAddress({ branch: { ...branch, fullAddress: null, address: null }, branchAddress: "legacy" })).toBe("legacy");
    expect(pickupAddress({ branch: null, branchAddress: "" })).toBeNull();
  });

  it("words APPROVED as not yet sent unless money was returned", () => {
    expect(refundStatusInfo({ status: "APPROVED", moneyReturned: false }).label).toBe("Approved - refund not sent yet");
    expect(refundStatusInfo({ status: "APPROVED", moneyReturned: true }).label).toBe("Refund sent");
    expect(refundStatusInfo({ status: "REQUESTED", moneyReturned: false }).label).toBe("Under review");
    expect(refundStatusInfo({ status: "UNKNOWN", moneyReturned: false }).label).toBe("Being verified");
  });

  it("maps conflict reasons to friendly messages", () => {
    const error = new ApiError("x", 409, "CONFLICT", [], { reason: "REFUND_EXCEEDS_PAID" });
    expect(refundActionError(error)).toMatch(/more than the amount you paid/);
  });
});

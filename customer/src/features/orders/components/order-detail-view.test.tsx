import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { orderDetail } from "@/test/checkout-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { OrderDetail } from "@/types/order";

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const orderService = { getOrders: vi.fn(), getOrder: vi.fn(), cancelOrder: vi.fn(), reviewOrder: vi.fn(), reorder: vi.fn(), getRefundRequests: vi.fn() };
vi.mock("@/services/order.service", () => orderService);

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/orders/order-1" }));

const { OrderDetailView } = await import("@/features/orders/components/order-detail-view");

const deliveredHistory: OrderDetail["statusHistory"] = [
  { fromStatus: null, toStatus: "PENDING", note: null, createdAt: "2026-10-01T10:00:00.000Z" },
  { fromStatus: "PENDING", toStatus: "CONFIRMED", note: null, createdAt: "2026-10-01T11:00:00.000Z" },
  { fromStatus: "CONFIRMED", toStatus: "PREPARING", note: null, createdAt: "2026-10-01T12:00:00.000Z" },
  { fromStatus: "PREPARING", toStatus: "OUT_FOR_DELIVERY", note: "Courier: Ahmed", createdAt: "2026-10-02T09:00:00.000Z" },
  { fromStatus: "OUT_FOR_DELIVERY", toStatus: "DELIVERED", note: null, createdAt: "2026-10-02T13:00:00.000Z" },
];

const delivered = (overrides: Partial<OrderDetail> = {}) =>
  orderDetail({
    status: "DELIVERED",
    statusHistory: deliveredHistory,
    completedAt: "2026-10-02T13:00:00.000Z",
    payment: { method: "CASH_ON_DELIVERY", status: "PAID", amount: 1210, paidAt: "2026-10-02T13:00:00.000Z" },
    canCancel: false,
    canReview: true,
    ...overrides,
  });

beforeEach(() => {
  Object.values(orderService).forEach((fn) => fn.mockReset());
  Object.values(toast).forEach((fn) => fn.mockReset());
  router.push.mockReset();
  orderService.getRefundRequests.mockResolvedValue({ eligibility: { eligible: false, reason: null, currency: "SAR", paidAmount: 0, refundableAmount: 0, items: [] }, requests: [] });
  orderService.getOrder.mockResolvedValue(orderDetail({ notes: "Call on arrival", discountAmount: 50, deliveryFee: 40, totalAmount: 1200 }));
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("OrderDetailView", () => {
  it("shows the order number, status, items, totals, address, payment and notes", async () => {
    renderWithClient(<OrderDetailView orderId="order-1" />);
    expect(screen.getByRole("status", { name: "Loading your order" })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 1, name: "Order #ORE-20261003-0001" })).toBeTruthy();
    expect(orderService.getOrder).toHaveBeenCalledWith("order-1");
    expect(screen.getByText("We've received your order")).toBeTruthy();

    const items = within(screen.getByRole("region", { name: "Items ordered" }));
    expect(items.getByText("Hydrating Cleanser")).toBeTruthy();
    expect(items.getByText("236 ml • SKU CRV-HYD-236")).toBeTruthy();
    expect(items.getByText("Qty: 2")).toBeTruthy();
    expect(items.getByText("860 SAR")).toBeTruthy();

    const summary = within(screen.getByRole("region", { name: "Payment summary" }));
    expect(summary.getByText("Subtotal (3 items)")).toBeTruthy();
    expect(summary.getByText("1,210 SAR")).toBeTruthy();
    expect(summary.getByText("−50 SAR")).toBeTruthy();
    expect(summary.getByText("40 SAR")).toBeTruthy();
    expect(screen.getByTestId("order-total").textContent).toBe("1,200 SAR");

    const delivery = within(screen.getByRole("region", { name: "Delivery information" }));
    expect(delivery.getByText("Abbas El Akkad, Building 15, Floor 3, Apt 7")).toBeTruthy();
    expect(delivery.getByText("Cash on delivery", { exact: false })).toBeTruthy();
    expect(screen.getByTestId("payment-status").textContent).toBe("Due on delivery");
    expect(delivery.getByText("Call on arrival")).toBeTruthy();
  });

  it("shows the loyalty discount and the points the delivered order earned", async () => {
    orderService.getOrder.mockResolvedValue(
      delivered({ loyaltyPointsRedeemed: 1000, loyaltyDiscountAmount: 100, loyaltyPointsEarned: 242, totalAmount: 1110 }),
    );
    renderWithClient(<OrderDetailView orderId="order-1" />);

    const summary = within(await screen.findByRole("region", { name: "Payment summary" }));
    expect(summary.getByText("Loyalty discount (1,000 points)")).toBeTruthy();
    expect(summary.getByText("−100 SAR")).toBeTruthy();
    expect(screen.getByTestId("order-total").textContent).toBe("1,110 SAR");
    expect(summary.getByText("Loyalty points earned").nextSibling?.textContent).toBe("+242 points");
  });

  it("tracks progress and history for a pending order", async () => {
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const progress = within(await screen.findByRole("list", { name: "Order progress" }));
    const steps = progress.getAllByRole("listitem");
    expect(steps).toHaveLength(5);
    expect(steps[0]?.getAttribute("aria-current")).toBe("step");
    expect(steps[0]?.textContent).toContain("current step");
    expect(steps[4]?.textContent).toContain("Delivered");
    expect(steps[4]?.textContent).toContain("not reached yet");
    expect(within(screen.getByRole("list", { name: "Status history" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("shows a delivered order as complete, with notes in its history and no cancel", async () => {
    orderService.getOrder.mockResolvedValue(delivered({ canReview: false }));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const progress = within(await screen.findByRole("list", { name: "Order progress" }));
    expect(progress.getAllByRole("listitem").every((step) => step.textContent?.includes("completed"))).toBe(true);
    const historyItems = within(screen.getByRole("list", { name: "Status history" })).getAllByRole("listitem");
    expect(historyItems).toHaveLength(5);
    expect(historyItems[0]?.textContent).toContain("Delivered");
    expect(screen.getByText("Courier: Ahmed")).toBeTruthy();
    expect(screen.getByTestId("payment-status").textContent).toBe("Paid");
    expect(screen.getByText("Completed on October 2, 2026")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Rate your/ })).toBeNull();
  });

  it("explains a cancelled order with its date and reason", async () => {
    orderService.getOrder.mockResolvedValue(
      orderDetail({
        status: "CANCELLED",
        statusHistory: [
          { fromStatus: null, toStatus: "PENDING", note: null, createdAt: "2026-10-03T10:00:00.000Z" },
          { fromStatus: "PENDING", toStatus: "CANCELLED", note: "Cancelled by customer", createdAt: "2026-10-03T10:30:00.000Z" },
        ],
        cancelledAt: "2026-10-03T10:30:00.000Z",
        cancelReason: "Cancelled by customer",
        canCancel: false,
      }),
    );
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const details = within(await screen.findByRole("region", { name: "Cancellation details" }));
    expect(details.getByText("Reason: Cancelled by customer")).toBeTruthy();
    expect(screen.getByText("This order was cancelled")).toBeTruthy();
    const steps = within(screen.getByRole("list", { name: "Order progress" })).getAllByRole("listitem");
    expect(steps).toHaveLength(2);
    expect(steps[1]?.textContent).toContain("Cancelled");
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
  });

  it("shows not found for a missing or foreign order without retrying", async () => {
    orderService.getOrder.mockRejectedValue(new ApiError("Order not found", 404));
    renderWithClient(<OrderDetailView orderId="someone-elses" />);
    expect(await screen.findByRole("heading", { name: "We couldn't find this order" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to my orders" }).getAttribute("href")).toBe("/orders");
    expect(orderService.getOrder).toHaveBeenCalledTimes(1);
  });

  it("treats a malformed id as not found", async () => {
    orderService.getOrder.mockRejectedValue(new ApiError("Validation failed", 422));
    renderWithClient(<OrderDetailView orderId="%%%" />);
    expect(await screen.findByRole("heading", { name: "We couldn't find this order" })).toBeTruthy();
  });

  it("offers a retry when the order fails to load", async () => {
    orderService.getOrder
      .mockRejectedValueOnce(new ApiError("down", 500))
      .mockRejectedValueOnce(new ApiError("down", 500))
      .mockResolvedValue(orderDetail());
    renderWithClient(<OrderDetailView orderId="order-1" />);
    expect(await screen.findByRole("heading", { name: "This order didn't load" }, { timeout: 4000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Order #ORE-20261003-0001" })).toBeTruthy();
  });

  it("falls back to a tile when an item has no image", async () => {
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const items = within(await screen.findByRole("region", { name: "Items ordered" }));
    expect(items.getAllByRole("listitem")).toHaveLength(2);
    expect(items.getByText("Niacinamide Serum")).toBeTruthy();
  });
});

describe("cancelling an order", () => {
  it("confirms, cancels once and shows the cancelled order", async () => {
    let resolveCancel: (value: OrderDetail) => void = () => {};
    orderService.cancelOrder.mockImplementation(() => new Promise<OrderDetail>((resolve) => (resolveCancel = resolve)));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));

    const dialog = within(screen.getByRole("alertdialog", { name: "Cancel this order?" }));
    expect(document.activeElement?.textContent).toBe("Keep order");
    fireEvent.click(dialog.getByRole("button", { name: "Yes, cancel order" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "Cancelling…" }).getAttribute("aria-disabled")).toBe("true"));
    fireEvent.click(dialog.getByRole("button", { name: "Cancelling…" }));
    expect(orderService.cancelOrder).toHaveBeenCalledTimes(1);
    expect(orderService.cancelOrder).toHaveBeenCalledWith("order-1");

    resolveCancel(
      orderDetail({ status: "CANCELLED", cancelledAt: "2026-10-03T10:30:00.000Z", cancelReason: "Cancelled by customer", canCancel: false }),
    );
    expect(await screen.findByRole("region", { name: "Cancellation details" })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    expect(toast.success).toHaveBeenCalled();
    expect(screen.getByText("Order #ORE-20261003-0001 was cancelled.")).toBeTruthy();
  });

  it("keeps the order when the customer changes their mind", async () => {
    renderWithClient(<OrderDetailView orderId="order-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep order" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(orderService.cancelOrder).not.toHaveBeenCalled();
  });

  it("explains a 409 and reloads the real order state", async () => {
    orderService.cancelOrder.mockRejectedValue(new ApiError("Order cannot be cancelled", 409));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));
    orderService.getOrder.mockResolvedValue(orderDetail({ status: "CONFIRMED", canCancel: false }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, cancel order" }));

    const dialog = within(screen.getByRole("alertdialog"));
    expect((await dialog.findByRole("alert")).textContent).toContain("can no longer be cancelled");
    await waitFor(() => expect(orderService.getOrder).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getAllByText("Confirmed").length).toBeGreaterThan(0));
  });

  it("hides Cancel when the backend does not allow it", async () => {
    orderService.getOrder.mockResolvedValue(orderDetail({ status: "PENDING", canCancel: false }));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
  });
});

describe("rating an order", () => {
  beforeEach(() => {
    orderService.getOrder.mockResolvedValue(delivered());
  });

  const openDialog = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Rate your products" }));
    return within(screen.getByRole("dialog", { name: "How was your order?" }));
  };
  const productGroup = (dialog: ReturnType<typeof within>, name: string) => within(dialog.getByRole("group", { name: `Rate ${name}` }));

  it("asks for a rating of every product and a meaningful comment", async () => {
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const dialog = await openDialog();
    expect(dialog.getByText("Delivered October 2, 2026")).toBeTruthy();
    expect(dialog.getAllByRole("group")).toHaveLength(2);

    fireEvent.click(dialog.getByRole("button", { name: "Submit rating" }));
    expect(dialog.getByText("Rate every product before submitting.")).toBeTruthy();
    expect(dialog.getAllByText("Choose a rating from 1 to 5 stars.")).toHaveLength(2);

    fireEvent.click(productGroup(dialog, "Hydrating Cleanser").getByRole("radio", { name: "4 stars, Very good" }));
    fireEvent.change(dialog.getByLabelText(/Your feedback/, { selector: "#rate-product-0-comment" }), { target: { value: "ok" } });
    fireEvent.click(dialog.getByRole("button", { name: "Submit rating" }));
    expect(dialog.getAllByText("Choose a rating from 1 to 5 stars.")).toHaveLength(1);
    expect(dialog.getByText("Write at least 3 characters, or leave it empty.")).toBeTruthy();
    expect(orderService.reviewOrder).not.toHaveBeenCalled();
  });

  it("submits one rating and feedback per product and shows each under its product", async () => {
    orderService.reviewOrder.mockResolvedValue(
      delivered({
        canReview: false,
        review: { rating: 4, comment: null, createdAt: "2026-10-03T08:00:00.000Z" },
        items: delivered().items.map((item, index) => ({
          ...item,
          review:
            index === 0
              ? { rating: 5, comment: "So gentle on my skin", createdAt: "2026-10-03T08:00:00.000Z" }
              : { rating: 3, comment: null, createdAt: "2026-10-03T08:00:00.000Z" },
        })),
      }),
    );
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const dialog = await openDialog();

    fireEvent.click(productGroup(dialog, "Hydrating Cleanser").getByRole("radio", { name: "5 stars, Excellent" }));
    fireEvent.change(dialog.getByLabelText(/Your feedback/, { selector: "#rate-product-0-comment" }), { target: { value: "  So gentle on my skin  " } });
    fireEvent.click(productGroup(dialog, "Niacinamide Serum").getByRole("radio", { name: "3 stars, Good" }));
    fireEvent.click(dialog.getByRole("button", { name: "Submit rating" }));

    await waitFor(() =>
      expect(orderService.reviewOrder).toHaveBeenCalledWith("order-1", {
        items: [
          { productId: "prod-1", rating: 5, comment: "So gentle on my skin" },
          { productId: "prod-2", rating: 3 },
        ],
      }),
    );
    const items = within(await screen.findByRole("region", { name: "Items ordered" }));
    expect(items.getByRole("img", { name: "5 out of 5 stars" })).toBeTruthy();
    expect(items.getByText("“So gentle on my skin”")).toBeTruthy();
    expect(items.getByRole("img", { name: "3 out of 5 stars" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Your rating" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toast.success).toHaveBeenCalled();
  });

  it("rates a single-product order with one set of stars", async () => {
    orderService.getOrder.mockResolvedValue(delivered({ items: delivered().items.slice(0, 1) }));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Rate your order" }));
    fireEvent.click(screen.getByRole("radio", { name: "2 stars, Fair" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit rating" }));
    await waitFor(() => expect(orderService.reviewOrder).toHaveBeenCalledWith("order-1", { items: [{ productId: "prod-1", rating: 2 }] }));
  });

  it("shows the order-wide rating of orders rated before products were rated one by one", async () => {
    orderService.getOrder.mockResolvedValue(
      delivered({ canReview: false, review: { rating: 5, comment: "Lovely packaging", createdAt: "2026-10-03T08:00:00.000Z" } }),
    );
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const card = within(await screen.findByRole("region", { name: "Your rating" }));
    expect(card.getByText("“Lovely packaging”")).toBeTruthy();
  });

  it("explains an already-rated conflict", async () => {
    orderService.reviewOrder.mockRejectedValue(new ApiError("You have already rated this order", 409));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const dialog = await openDialog();
    fireEvent.click(productGroup(dialog, "Hydrating Cleanser").getByRole("radio", { name: "2 stars, Fair" }));
    fireEvent.click(productGroup(dialog, "Niacinamide Serum").getByRole("radio", { name: "4 stars, Very good" }));
    fireEvent.click(dialog.getByRole("button", { name: "Submit rating" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("You've already rated this order.");
    await waitFor(() => expect(orderService.getOrder).toHaveBeenCalledTimes(2));
  });
});

describe("reordering", () => {
  const reorderResult = (overrides: Record<string, unknown> = {}) => ({
    cart: { id: "cart-1", items: [], summary: { totalItems: 3, totalPrice: 1300, couponDiscount: 0, total: 1300 }, coupon: null },
    items: [
      { orderItemId: "oi-0", productName: "Hydrating Cleanser", sizeLabel: "236 ml", status: "ADDED", requestedQuantity: 2, addedQuantity: 2, previousUnitPrice: 430, currentUnitPrice: 475 },
      { orderItemId: "oi-1", productName: "Niacinamide Serum", sizeLabel: null, status: "ADDED", requestedQuantity: 1, addedQuantity: 1, previousUnitPrice: 350, currentUnitPrice: 350 },
    ],
    priceChangedCount: 1,
    ...overrides,
  });

  it("puts a finished order back in the cart at today's prices and opens the cart", async () => {
    orderService.getOrder.mockResolvedValue(delivered({ canReview: false }));
    orderService.reorder.mockResolvedValue(reorderResult());
    renderWithClient(<OrderDetailView orderId="order-1" />);

    fireEvent.click(await screen.findByRole("button", { name: "Reorder #ORE-20261003-0001" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/cart"));
    expect(orderService.reorder).toHaveBeenCalledWith("order-1");
    expect(toast.info).toHaveBeenCalledWith("Added to your cart", {
      description: "1 product changed price since this order; your cart uses today's prices.",
    });
  });

  it("explains products that couldn't be added", async () => {
    orderService.getOrder.mockResolvedValue(delivered({ canReview: false }));
    orderService.reorder.mockResolvedValue(
      reorderResult({
        priceChangedCount: 0,
        items: [
          { orderItemId: "oi-0", productName: "Hydrating Cleanser", sizeLabel: null, status: "PARTIAL", requestedQuantity: 2, addedQuantity: 1, previousUnitPrice: 430, currentUnitPrice: 430 },
          { orderItemId: "oi-1", productName: "Niacinamide Serum", sizeLabel: null, status: "UNAVAILABLE", requestedQuantity: 1, addedQuantity: 0, previousUnitPrice: 350, currentUnitPrice: null },
        ],
      }),
    );
    renderWithClient(<OrderDetailView orderId="order-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reorder #ORE-20261003-0001" }));

    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith("Some products were added to your cart", {
        description: "Your cart uses today's prices. 1 product isn't available right now. Some quantities were lowered to what's in stock.",
      }),
    );
  });

  it("stays on the order when nothing can be added", async () => {
    orderService.getOrder.mockResolvedValue(delivered({ canReview: false }));
    orderService.reorder.mockRejectedValue(new ApiError("None of the products from this order can be added to your cart right now", 409));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reorder #ORE-20261003-0001" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("None of the products from this order can be added to your cart right now"));
    expect(router.push).not.toHaveBeenCalled();
  });

  it("is not offered while the order is still in progress", async () => {
    renderWithClient(<OrderDetailView orderId="order-1" />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: /^Reorder/ })).toBeNull();
  });

  it("shows each status note under its own status, with timestamps, and nothing for empty notes", async () => {
    orderService.getOrder.mockResolvedValue(
      delivered({
        statusHistory: [
          { fromStatus: null, toStatus: "PENDING", note: null, createdAt: "2026-10-01T10:00:00.000Z" },
          { fromStatus: "PENDING", toStatus: "CONFIRMED", note: "Confirmed by phone", createdAt: "2026-10-01T11:00:00.000Z" },
          { fromStatus: "CONFIRMED", toStatus: "PREPARING", note: "   ", createdAt: "2026-10-01T12:00:00.000Z" },
          { fromStatus: "PREPARING", toStatus: "OUT_FOR_DELIVERY", note: "Courier: Ahmed <b>x</b>", createdAt: "2026-10-02T09:00:00.000Z" },
          { fromStatus: "OUT_FOR_DELIVERY", toStatus: "DELIVERED", note: "ملاحظة بالعربية", createdAt: "2026-10-02T13:00:00.000Z" },
        ],
      }),
    );
    renderWithClient(<OrderDetailView orderId="order-1" />);
    const history = within(await screen.findByRole("list", { name: "Status history" }));
    const rows = history.getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(within(rows[0] as HTMLElement).getByText(/ملاحظة بالعربية/)).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText(/Courier: Ahmed <b>x<\/b>/)).toBeTruthy();
    expect(within(rows[2] as HTMLElement).queryByTestId("status-note")).toBeNull();
    expect(within(rows[3] as HTMLElement).getByText(/Confirmed by phone/)).toBeTruthy();
    expect(within(rows[4] as HTMLElement).queryByTestId("status-note")).toBeNull();
    expect(history.getAllByTestId("status-note")).toHaveLength(3);
    expect(screen.queryByText("null")).toBeNull();
    expect(rows.every((row) => row.querySelector("time"))).toBe(true);
  });

  it("shows the pickup branch address and phone, or a neutral line without inventing one", async () => {
    const pickup = { branchId: "b1", branchName: "Nasr City Branch", branchAddress: "", pickupCode: "123456", estimatedReadyAt: null, readyAt: null, pickedUpAt: null };
    orderService.getOrder.mockResolvedValue(
      orderDetail({ fulfillmentType: "PICKUP", pickup: { ...pickup, branch: { id: "b1", name: "Nasr City Branch", address: "12 Abbas St", fullAddress: "12 Abbas St, Nasr City, Cairo", district: "Nasr City", city: "Cairo", phone: "+201000000022" } } }),
    );
    const first = renderWithClient(<OrderDetailView orderId="order-1" />);
    expect((await screen.findByTestId("pickup-branch-address")).textContent).toBe("12 Abbas St, Nasr City, Cairo");
    expect(screen.getByText(/Branch phone/)).toBeTruthy();
    first.unmount();
    cleanup();
    orderService.getOrder.mockResolvedValue(orderDetail({ fulfillmentType: "PICKUP", pickup: { ...pickup, branchAddress: "Legacy address" } }));
    const second = renderWithClient(<OrderDetailView orderId="order-1" />);
    expect((await screen.findByTestId("pickup-branch-address")).textContent).toBe("Legacy address");
    expect(screen.queryByText(/Branch phone/)).toBeNull();
    second.unmount();
    cleanup();
    orderService.getOrder.mockResolvedValue(orderDetail({ fulfillmentType: "PICKUP", pickup }));
    renderWithClient(<OrderDetailView orderId="order-1" />);
    expect((await screen.findByTestId("pickup-branch-address")).textContent).toBe("Branch address not available");
  });
});

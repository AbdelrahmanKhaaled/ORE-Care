import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/types/api-error";
import type { OrderDetail } from "@/types/admin";

/**
 * Regression for the 422 "Reason code is required to cancel an order": both dashboard entry points (orders list = compact
 * actions, order details = default actions) must send a supported reasonCode with status CANCELLED.
 */
const updateOrderStatus = vi.fn();
const getCancellationReasons = vi.fn();
vi.mock("@/services/api/orders.api", () => ({
  updateOrderStatus: (...args: unknown[]) => updateOrderStatus(...args),
  getCancellationReasons: () => getCancellationReasons(),
}));
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/notify", () => ({ notifySuccess: vi.fn() }));

import { OrderStatusActions } from "./order-status-actions";

const REASONS = [
  { code: "CUSTOMER_REQUEST", label: { en: "Customer request", ar: "بناءً على طلب العميل" }, policy: "5.1", requiresNote: false },
  { code: "PRODUCT_UNAVAILABLE", label: { en: "Product unavailable", ar: "المنتج غير متوفر" }, policy: "5.4", requiresNote: false },
];

const wrap = (node: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>);

const order = (over: Record<string, unknown> = {}) =>
  ({ id: "o1", orderNumber: "ORE-1", status: "PENDING", fulfillmentType: "DELIVERY", erpApproval: null, ...over }) as unknown as OrderDetail;

async function openCancel(variant: "default" | "compact") {
  wrap(<OrderStatusActions order={order()} variant={variant} />);
  const button = variant === "compact" ? screen.getByTitle(/cancel order ORE-1/i) : screen.getByRole("button", { name: /cancel order/i });
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("option", { name: /Customer request/ })).toBeTruthy());
}

describe.each(["default", "compact"] as const)("Cancellation from the %s actions", (variant) => {
  afterEach(() => { cleanup(); updateOrderStatus.mockReset(); getCancellationReasons.mockReset(); });

  it("lists the backend reason codes with localized labels and keeps the cancellation warning", async () => {
    getCancellationReasons.mockResolvedValue(REASONS);
    await openCancel(variant);
    expect(screen.getByRole("option", { name: "Customer request — بناءً على طلب العميل" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Product unavailable — المنتج غير متوفر" })).toBeTruthy();
    expect(screen.getByText(/cannot be undone/i)).toBeTruthy();
  });

  it("refuses to submit without a reason (no API call)", async () => {
    getCancellationReasons.mockResolvedValue(REASONS);
    await openCancel(variant);
    fireEvent.click(screen.getAllByRole("button", { name: /cancel order/i }).at(-1)!);
    expect(await screen.findByText("Select a cancellation reason")).toBeTruthy();
    expect(updateOrderStatus).not.toHaveBeenCalled();
  });

  it("sends exactly { status: CANCELLED, reasonCode, note }", async () => {
    getCancellationReasons.mockResolvedValue(REASONS);
    updateOrderStatus.mockResolvedValue(order({ status: "CANCELLED" }));
    await openCancel(variant);
    fireEvent.change(screen.getByLabelText(/Cancellation reason/), { target: { value: "PRODUCT_UNAVAILABLE" } });
    fireEvent.change(screen.getByLabelText(/Note to the customer/), { target: { value: "  Out of stock, sorry  " } });
    fireEvent.click(screen.getAllByRole("button", { name: /cancel order/i }).at(-1)!);
    await waitFor(() => expect(updateOrderStatus).toHaveBeenCalledTimes(1));
    expect(updateOrderStatus).toHaveBeenCalledWith("o1", { status: "CANCELLED", reasonCode: "PRODUCT_UNAVAILABLE", note: "Out of stock, sorry" });
  });

  it("shows a backend validation error on the reason field", async () => {
    getCancellationReasons.mockResolvedValue(REASONS);
    updateOrderStatus.mockRejectedValue(new ApiError("Request validation failed", 422, "VALIDATION_ERROR",
      [{ path: "reasonCode", message: "Reason code is required to cancel an order" }] as never));
    await openCancel(variant);
    fireEvent.change(screen.getByLabelText(/Cancellation reason/), { target: { value: "CUSTOMER_REQUEST" } });
    fireEvent.click(screen.getAllByRole("button", { name: /cancel order/i }).at(-1)!);
    expect(await screen.findByText("Reason code is required to cancel an order")).toBeTruthy();
  });

  it("does not allow submission when the reasons cannot be loaded (nothing is hardcoded)", async () => {
    getCancellationReasons.mockRejectedValue(new Error("network"));
    wrap(<OrderStatusActions order={order()} variant={variant} />);
    fireEvent.click(variant === "compact" ? screen.getByTitle(/cancel order ORE-1/i) : screen.getByRole("button", { name: /cancel order/i }));
    expect(await screen.findByText(/could not be loaded/i)).toBeTruthy();
    const submit = screen.getAllByRole("button", { name: /cancel order/i }).at(-1) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });
});

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { orderDetail } from "@/test/checkout-fixtures";
import { renderWithClient } from "@/test/utils";
import type { OrderDetail } from "@/types/order";

const orderService = { confirmReceipt: vi.fn() };
vi.mock("@/services/order.service", () => orderService);

const { ConfirmReceipt } = await import("@/features/orders/components/confirm-receipt");

const order = (over: Partial<OrderDetail>) => orderDetail({ fulfillmentType: "DELIVERY", ...over } as Partial<OrderDetail>);

describe("ConfirmReceipt (receipt confirmation, expected delivery, completion)", () => {
  afterEach(() => { cleanup(); orderService.confirmReceipt.mockReset(); });

  it("offers confirmation while DELIVERED inside the 24-hour window and explains the automatic completion", async () => {
    orderService.confirmReceipt.mockResolvedValue(undefined);
    renderWithClient(<ConfirmReceipt order={order({ status: "DELIVERED", canConfirmReceipt: true,
      completion: { state: "AWAITING_CONFIRMATION", receivedAt: "2026-12-26T10:00:00Z", receiptConfirmedAt: null, autoCompleteDueAt: "2026-12-27T10:00:00Z", completedAt: null, source: null } })} />);
    expect(screen.getByText(/completes automatically/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /confirm i received my order/i }));
    await waitFor(() => expect(orderService.confirmReceipt).toHaveBeenCalledTimes(1));
  });

  it("shows the carrier's expected delivery date (never an estimate) and no button when the backend does not allow it", () => {
    renderWithClient(<ConfirmReceipt order={order({ status: "PREPARING", canConfirmReceipt: false, expectedDeliveryDate: "2026-12-29" })} />);
    expect(screen.getByText(/Expected delivery:/)).toBeTruthy();
    expect(screen.getByText(/29 December 2026/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("renders nothing for pickup orders, and nothing without a date or action", () => {
    const { container } = renderWithClient(<ConfirmReceipt order={order({ fulfillmentType: "PICKUP", status: "READY_FOR_PICKUP" })} />);
    expect(container.innerHTML).toBe("");
    cleanup();
    const second = renderWithClient(<ConfirmReceipt order={order({ status: "PREPARING", canConfirmReceipt: false })} />);
    expect(second.container.innerHTML).toBe("");
  });

  it("keeps the legacy rule (out for delivery) when the backend sends no flag", () => {
    renderWithClient(<ConfirmReceipt order={order({ status: "OUT_FOR_DELIVERY" })} />);
    expect(screen.getByRole("button", { name: /confirm i received my order/i })).toBeTruthy();
  });
});

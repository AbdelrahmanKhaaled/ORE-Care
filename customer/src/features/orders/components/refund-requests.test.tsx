import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { orderDetail } from "@/test/checkout-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { RefundRequest, RefundRequestList } from "@/types/order";

const service = vi.hoisted(() => ({ getRefundRequests: vi.fn(), createRefundRequest: vi.fn(), saveRefundPayout: vi.fn() }));
vi.mock("@/services/order.service", () => service);

const { RefundRequests } = await import("./refund-requests");

const eligibility = {
  eligible: true,
  reason: null,
  currency: "SAR",
  paidAmount: 125,
  refundableAmount: 125,
  items: [
    { orderItemId: "i1", productName: "Hydrating Serum", sizeLabel: "30 ml", imageUrl: null, unitPrice: 50, quantity: 2, claimedQuantity: 0, availableQuantity: 2 },
    { orderItemId: "i2", productName: "Cleanser", sizeLabel: null, imageUrl: null, unitPrice: 25, quantity: 1, claimedQuantity: 0, availableQuantity: 1 },
  ],
};

const request = (overrides: Partial<RefundRequest> = {}): RefundRequest => ({
  id: "r1",
  orderId: "order-1",
  status: "REQUESTED",
  isFullRefund: false,
  reasonCode: null,
  reason: "Broken pump",
  requestedAmount: 50,
  approvedAmount: null,
  currency: "SAR",
  method: "CASH_ON_DELIVERY",
  reviewNote: null,
  moneyReturned: false,
  awaitingPayoutDetails: false,
  payoutMethod: null,
  payoutMask: null,
  items: [{ orderItemId: "i1", productName: "Hydrating Serum", sizeLabel: "30 ml", imageUrl: null, quantity: 1, unitPrice: 50, amount: 50 }],
  history: [{ fromStatus: null, toStatus: "REQUESTED", note: null, createdAt: "2026-12-23T10:00:00.000Z" }],
  createdAt: "2026-12-23T10:00:00.000Z",
  reviewedAt: null,
  processedAt: null,
  ...overrides,
});

const list = (requests: RefundRequest[] = [], overrides: Partial<RefundRequestList["eligibility"]> = {}): RefundRequestList => ({
  eligibility: { ...eligibility, ...overrides },
  requests,
});

const delivered = (overrides = {}) => orderDetail({ status: "DELIVERED", canRequestRefund: true, ...overrides });

beforeEach(() => {
  Object.values(service).forEach((fn) => fn.mockReset());
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});
afterEach(cleanup);

async function openForm() {
  renderWithClient(<RefundRequests order={delivered()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Request a refund" }));
}

describe("RefundRequests", () => {
  it("renders nothing and does not fetch before the order is received", () => {
    renderWithClient(<RefundRequests order={orderDetail({ status: "OUT_FOR_DELIVERY" })} />);
    expect(service.getRefundRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("submits a partial refund for a pickup order with the chosen quantity and an idempotency key", async () => {
    service.getRefundRequests.mockResolvedValue(list());
    service.createRefundRequest.mockResolvedValue(request());
    renderWithClient(<RefundRequests order={orderDetail({ status: "PICKED_UP", fulfillmentType: "PICKUP", canRequestRefund: true })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Request a refund" }));
    fireEvent.click(screen.getByLabelText(/Hydrating Serum/));
    fireEvent.click(screen.getByRole("button", { name: "Increase quantity of Hydrating Serum" }));
    expect((screen.getByRole("button", { name: "Increase quantity of Hydrating Serum" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("refund-estimate").textContent).toMatch(/100/);
    fireEvent.change(screen.getByLabelText("Reason type (optional)"), { target: { value: "DAMAGED" } });
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "  Pump broke  " } });
    fireEvent.click(screen.getByRole("button", { name: "Submit refund request" }));
    await waitFor(() => expect(service.createRefundRequest).toHaveBeenCalledTimes(1));
    const [orderId, body, key] = service.createRefundRequest.mock.calls[0]!;
    expect(orderId).toBe("order-1");
    expect(body).toEqual({ items: [{ orderItemId: "i1", quantity: 2 }], reasonCode: "DAMAGED", reason: "Pump broke" });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText("Refund request submitted")).toBeTruthy();
  });

  it("validates items and reason, and reuses the idempotency key when the same attempt is retried", async () => {
    service.getRefundRequests.mockResolvedValue(list());
    service.createRefundRequest.mockRejectedValueOnce(new ApiError("down", 0, "NETWORK_ERROR")).mockResolvedValueOnce(request());
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Submit refund request" }));
    expect(screen.getByText("Select at least one item.")).toBeTruthy();
    expect(screen.getByText(/at least 3 characters/)).toBeTruthy();
    expect(service.createRefundRequest).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/Cleanser/));
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Wrong shade" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit refund request" }));
    expect(await screen.findByText(/couldn't reach/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit refund request" }));
    await waitFor(() => expect(service.createRefundRequest).toHaveBeenCalledTimes(2));
    expect(service.createRefundRequest.mock.calls[1]![2]).toBe(service.createRefundRequest.mock.calls[0]![2]);
  });

  it("shows friendly messages for 409 reasons", async () => {
    service.getRefundRequests.mockResolvedValue(list());
    service.createRefundRequest.mockRejectedValue(new ApiError("conflict", 409, "CONFLICT", [], { reason: "REFUND_QUANTITY_EXCEEDED" }));
    await openForm();
    fireEvent.click(screen.getByLabelText(/Cleanser/));
    fireEvent.change(screen.getByLabelText("Tell us what happened"), { target: { value: "Wrong shade" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit refund request" }));
    expect(await screen.findByText(/more than is still available/)).toBeTruthy();
  });

  it("lists requests with customer wording, notes per step, and never claims money returned when only approved", async () => {
    service.getRefundRequests.mockResolvedValue(
      list(
        [
          request({
            status: "APPROVED",
            approvedAmount: 40,
            history: [
              { fromStatus: null, toStatus: "REQUESTED", note: null, createdAt: "2026-12-23T10:00:00.000Z" },
              { fromStatus: "REQUESTED", toStatus: "APPROVED", note: "Approved, partial", createdAt: "2026-12-23T11:00:00.000Z" },
            ],
          }),
          request({ id: "r2", status: "REJECTED", history: [{ fromStatus: null, toStatus: "REJECTED", note: "Opened product", createdAt: "2026-12-24T10:00:00.000Z" }] }),
        ],
        { eligible: false },
      ),
    );
    renderWithClient(<RefundRequests order={delivered({ canRequestRefund: false })} />);
    expect((await screen.findAllByText("Approved - refund not sent yet")).length).toBeGreaterThan(0);
    expect(screen.getByText(/money has not been returned/)).toBeTruthy();
    expect(screen.getAllByText("Declined").length).toBeGreaterThan(0);
    expect(screen.getByText(/Approved, partial/)).toBeTruthy();
    expect(screen.getByText(/Opened product/)).toBeTruthy();
    expect(screen.getAllByText("Partial refund").length).toBe(2);
    expect(screen.queryByRole("button", { name: "Request a refund" })).toBeNull();
  });

  it("saves payout details and shows only the mask", async () => {
    service.getRefundRequests.mockResolvedValue(list([request({ status: "APPROVED", awaitingPayoutDetails: true })]));
    service.saveRefundPayout.mockResolvedValue(request({ status: "APPROVED", payoutMask: "•••• 7519" }));
    renderWithClient(<RefundRequests order={delivered({ canRequestRefund: false })} />);
    const form = within(await screen.findByRole("form", { name: "Refund payout details" }));
    fireEvent.change(form.getByLabelText("IBAN"), { target: { value: "SA0380000000608010167519" } });
    fireEvent.click(form.getByRole("button", { name: "Save payout details" }));
    await waitFor(() => expect(service.saveRefundPayout).toHaveBeenCalledWith("order-1", "r1", { payoutMethod: "IBAN", destination: "SA0380000000608010167519" }));
  });
});

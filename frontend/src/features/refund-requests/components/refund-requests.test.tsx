import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RefundRequest } from "@/types/admin";

const api = {
  getRefundRequests: vi.fn(), decideRefundRequest: vi.fn(), processRefundRequest: vi.fn(), recordRefundResult: vi.fn(),
};
vi.mock("@/services/api/refund-requests.api", () => ({
  getRefundRequests: (...a: unknown[]) => api.getRefundRequests(...a),
  decideRefundRequest: (...a: unknown[]) => api.decideRefundRequest(...a),
  processRefundRequest: (...a: unknown[]) => api.processRefundRequest(...a),
  recordRefundResult: (...a: unknown[]) => api.recordRefundResult(...a),
}));
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/notify", () => ({ notifySuccess: vi.fn() }));

import { RefundRequestsCard } from "./refund-requests-card";

const wrap = (node: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>);

const request = (over: Partial<RefundRequest> = {}): RefundRequest => ({
  id: "r1", orderId: "o1", status: "REQUESTED", isFullRefund: false, reasonCode: "DAMAGED", reason: "The pump arrived broken",
  requestedAmount: 50, approvedAmount: null, currency: "SAR", method: "CASH_ON_DELIVERY", reviewNote: null, moneyReturned: false,
  awaitingPayoutDetails: false, payoutMethod: "IBAN", payoutMask: "•••• 7519",
  items: [{ orderItemId: "i1", productName: "Hydrating Serum", sizeLabel: "30 ml", imageUrl: null, quantity: 1, unitPrice: 50, amount: 50 }],
  history: [{ fromStatus: null, toStatus: "REQUESTED", note: "Received", createdAt: "2026-12-23T10:00:00.000Z" }],
  createdAt: "2026-12-23T10:00:00.000Z", reviewedAt: null, processedAt: null, attempts: 0, lastError: null, payoutReference: null,
  ...over,
});

const show = (r: RefundRequest) => { api.getRefundRequests.mockResolvedValue({ items: [r], pagination: { page: 1, limit: 50, total: 1, totalPages: 1 } }); wrap(<RefundRequestsCard orderId="o1" />); };
const NOTE = "Note (visible to the customer)";

describe("Refund requests card", () => {
  afterEach(() => { cleanup(); Object.values(api).forEach((m) => m.mockReset()); });

  it("lists the request with items, amounts, reason, notes, masked payout and admin-only fields", async () => {
    show(request({ lastError: "Bank timeout", attempts: 2, status: "FAILED" }));
    expect(await screen.findByText("1 × Hydrating Serum (30 ml)")).toBeTruthy();
    expect(screen.getByText("The pump arrived broken")).toBeTruthy();
    expect(screen.getByText("Received")).toBeTruthy();
    expect(screen.getByText(/•••• 7519/)).toBeTruthy();
    expect(screen.getByText(/Bank timeout/)).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    expect(api.getRefundRequests).toHaveBeenCalledWith({ orderId: "o1", limit: 50 });
  });

  it("shows an empty state", async () => {
    api.getRefundRequests.mockResolvedValue({ items: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 1 } });
    wrap(<RefundRequestsCard orderId="o1" />);
    expect(await screen.findByText("No refund requests for this order.")).toBeTruthy();
  });

  it("approves with an optional amount and makes clear that no money is sent", async () => {
    api.decideRefundRequest.mockResolvedValue(request({ status: "APPROVED" }));
    show(request());
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(screen.getByRole("dialog").textContent).toMatch(/Approving does not send any money/i);
    fireEvent.change(screen.getByLabelText(NOTE), { target: { value: "Looks fine" } });
    fireEvent.change(screen.getByLabelText(/Approved amount/), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve request" }));
    await waitFor(() => expect(api.decideRefundRequest).toHaveBeenCalledWith("r1", { status: "APPROVED", note: "Looks fine", approvedAmount: 40 }));
  });

  it("approves with the requested amount by default", async () => {
    api.decideRefundRequest.mockResolvedValue(request({ status: "APPROVED" }));
    show(request());
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve request" }));
    await waitFor(() => expect(api.decideRefundRequest).toHaveBeenCalledWith("r1", { status: "APPROVED", note: undefined }));
  });

  it("requires a note to reject", async () => {
    api.decideRefundRequest.mockResolvedValue(request({ status: "REJECTED" }));
    show(request());
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Reject request" }));
    expect(await screen.findByText(/note is required/i)).toBeTruthy();
    expect(api.decideRefundRequest).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(new RegExp(NOTE.replace(/[()]/g, "\\$&"))), { target: { value: "Used product" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject request" }));
    await waitFor(() => expect(api.decideRefundRequest).toHaveBeenCalledWith("r1", { status: "REJECTED", note: "Used product" }));
  });

  it("starts the payout for an APPROVED request", async () => {
    api.processRefundRequest.mockResolvedValue(request({ status: "PROCESSING" }));
    show(request({ status: "APPROVED", approvedAmount: 50, inspectedAt: "2026-12-27T10:00:00Z" }));
    expect(await screen.findByText(/no money has been returned/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start payout" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Start payout" }));
    await waitFor(() => expect(api.processRefundRequest).toHaveBeenCalledWith("r1", undefined));
  });

  it("disables Start payout with an explanation while payout details are missing", async () => {
    show(request({ status: "APPROVED", awaitingPayoutDetails: true, payoutMask: null, payoutMethod: null, inspectedAt: "2026-12-27T10:00:00Z" }));
    const button = await screen.findByRole("button", { name: "Start payout" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/has not provided payout details/i)).toBeTruthy();
  });

  it("records REFUNDED only with a payout reference", async () => {
    api.recordRefundResult.mockResolvedValue(request({ status: "REFUNDED" }));
    show(request({ status: "PROCESSING", attempts: 1 }));
    fireEvent.click(await screen.findByRole("button", { name: "Record result" }));
    fireEvent.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText(/payout reference .* is required/i)).toBeTruthy();
    expect(api.recordRefundResult).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Payout reference/), { target: { value: "TRX-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText(/Confirm that the transfer was really completed/i)).toBeTruthy(); // explicit attestation needed
    expect(api.recordRefundResult).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Save result" }));
    await waitFor(() => expect(api.recordRefundResult).toHaveBeenCalledWith("r1", { outcome: "REFUNDED", payoutReference: "TRX-1", confirmPayoutCompleted: true, note: undefined }));
  });

  it("requires an internal error description for FAILED", async () => {
    api.recordRefundResult.mockResolvedValue(request({ status: "FAILED" }));
    show(request({ status: "PROCESSING", attempts: 1 }));
    fireEvent.click(await screen.findByRole("button", { name: "Record result" }));
    fireEvent.change(screen.getByLabelText("Result"), { target: { value: "FAILED" } });
    fireEvent.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText(/Describe what went wrong/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Error description/), { target: { value: "Wrong IBAN" } });
    fireEvent.click(screen.getByRole("button", { name: "Save result" }));
    await waitFor(() => expect(api.recordRefundResult).toHaveBeenCalledWith("r1", { outcome: "FAILED", error: "Wrong IBAN", note: undefined }));
  });
});

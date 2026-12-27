import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail, RefundRequest } from "@/types/admin";

vi.mock("@/services/api/refund-requests.api", () => ({ fetchEvidenceUrl: vi.fn(), recordInspection: vi.fn(), completeExchange: vi.fn() }));
vi.mock("@/services/api/orders.api", () => ({ getOrderTimeline: vi.fn(async () => ({ entries: [] })), retryJob: vi.fn() }));
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { AfterSalesDetails } from "./after-sales-details";
import { RefundRequestPanel } from "./refund-request-panel";
import { OrderLifecycleCard } from "@/features/orders/components/order-lifecycle-cards";

const wrap = (node: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

const request = (over: Partial<RefundRequest> = {}) => ({
  id: "r1", orderId: "o1", status: "REQUESTED", isFullRefund: false, reasonCode: "CHANGE_OF_MIND", reason: "Other shade", requestedAmount: 0,
  approvedAmount: null, currency: "SAR", method: "CASH_ON_DELIVERY", reviewNote: null, moneyReturned: false, awaitingPayoutDetails: false,
  payoutMethod: null, payoutMask: null, history: [], createdAt: "2026-12-26T10:00:00Z", reviewedAt: null, processedAt: null, attempts: 0,
  lastError: null, payoutReference: null,
  items: [{ orderItemId: "i1", productName: "Serum", sizeLabel: null, imageUrl: null, quantity: 1, unitPrice: 50, amount: 0,
    replacementProductName: "Serum Rose", replacementUnitPrice: 80 }],
  ...over,
}) as RefundRequest;

describe("after-sales dashboard details", () => {
  afterEach(() => cleanup());

  it("explains the manual-review reasons, the replacement and the price difference that is never charged automatically", () => {
    wrap(<AfterSalesDetails request={request({ requestType: "EXCHANGE", reviewRequired: true,
      reviewReasons: ["RETURN_WINDOW_CONFLICT_2_VS_3_DAYS", "PERSONAL_CARE_EXCLUSION_TO_CONFIRM"],
      priceDifference: { amount: 30, status: "PENDING_MANUAL_SETTLEMENT", direction: "CUSTOMER_PAYS" },
      policyVersion: "KSA-v1.1-draft", policyEvaluation: { decision: { status: "REQUIRES_MANUAL_REVIEW", rules: ["1.7", "1.3"], reasons: [], deadline: null, message: null } } })} />);
    expect(screen.getByText("Exchange")).toBeTruthy();
    expect(screen.getByText("Manual review")).toBeTruthy();
    expect(screen.getByText(/2-day vs 3-day/)).toBeTruthy();
    expect(screen.getByText(/Serum Rose/)).toBeTruthy();
    expect(screen.getByText(/owed by the customer/)).toBeTruthy();
    expect(screen.getByText(/never charged or refunded automatically/)).toBeTruthy();
  });

  it("shows carrier tracking, expected delivery and the 24-hour completion window", () => {
    const order = { tracking: { carrier: "LOGESTECHS", status: "DELIVERED", rawStatus: "DELIVERED_TO_RECIPIENT", trackingNumber: "LGT7001", trackingUrl: null,
      expectedDelivery: { date: "2026-12-29", kind: "DATE" }, handedOverAt: "2026-12-27T08:00:00Z", deliveredAt: "2026-12-28T10:00:00Z", lastEventAt: null,
      exception: { reason: "CARRIER_RETURNED_BY_RECIPIENT", at: null } },
      completion: { state: "AWAITING_CONFIRMATION", receivedAt: "2026-12-28T10:00:00Z", receiptConfirmedAt: null, autoCompleteDueAt: "2026-12-29T10:00:00Z", completedAt: null, source: null } } as unknown as OrderDetail;
    wrap(<OrderLifecycleCard order={order} />);
    expect(screen.getByText(/DELIVERED \(DELIVERED_TO_RECIPIENT\)/)).toBeTruthy();
    expect(screen.getByText("LGT7001")).toBeTruthy();
    expect(screen.getByText(/24-hour confirmation window open/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("CARRIER_RETURNED_BY_RECIPIENT");
  });

  it("does not offer a payout of returned goods before the inspection (server enforces RETURN_NOT_INSPECTED too)", () => {
    const approved = request({ status: "APPROVED", requestType: "REFUND", requestedAmount: 50, approvedAmount: 50, payoutMask: "•••• 7519", inspectedAt: null,
      items: [{ orderItemId: "i1", productName: "Serum", sizeLabel: null, imageUrl: null, quantity: 1, unitPrice: 50, amount: 50 }] });
    wrap(<RefundRequestPanel request={approved} />);
    expect(screen.queryByRole("button", { name: /start payout/i })).toBeNull();
    expect(screen.getByRole("button", { name: /record return inspection/i })).toBeTruthy();
    expect(screen.getByText(/before the payout/i)).toBeTruthy();
    cleanup();
    wrap(<RefundRequestPanel request={{ ...approved, inspectedAt: "2026-12-27T10:00:00Z" }} />);
    expect(screen.getByRole("button", { name: /start payout/i })).toBeTruthy();
  });
});

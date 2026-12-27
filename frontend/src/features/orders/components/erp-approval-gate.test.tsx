import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/types/api-error";
import type { OrderDetail } from "@/types/admin";

const updateOrderStatus = vi.fn();
vi.mock("@/services/api/orders.api", () => ({
  updateOrderStatus: (...args: unknown[]) => updateOrderStatus(...args),
  getCancellationReasons: async () => [{ code: "CUSTOMER_REQUEST", label: { en: "Customer request", ar: "بناءً على طلب العميل" }, policy: "5.1", requiresNote: false }],
}));
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/notify", () => ({ notifySuccess: vi.fn() }));

import { ERP_GATE_COPY, ErpApprovalRequiredDialog } from "./erp-approval-required-dialog";
import { ErpApprovalBadge } from "./order-badges";
import { OrderErpApprovalCard } from "./order-info-cards";
import { OrderStatusActions } from "./order-status-actions";

const wrap = (node: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{node}</QueryClientProvider>);

const order = (over: Record<string, unknown> = {}) =>
  ({ id: "o1", orderNumber: "ORE-1", status: "CONFIRMED", fulfillmentType: "DELIVERY",
    erpApproval: { status: "PENDING", approvedAt: null, invoiceNumber: null }, ...over }) as unknown as OrderDetail;

const startPreparing = () => screen.getByRole("button", { name: /start preparing/i });

describe("ERP approval gate", () => {
  afterEach(() => { cleanup(); updateOrderStatus.mockReset(); });

  it.each(["DELIVERY", "PICKUP"] as const)("blocks CONFIRMED -> PREPARING for a PENDING %s order without calling the API", (fulfillmentType) => {
    wrap(<OrderStatusActions order={order({ fulfillmentType })} />);
    fireEvent.click(startPreparing());
    expect(screen.getByText(ERP_GATE_COPY.en.title)).toBeTruthy();
    expect(screen.getByText(ERP_GATE_COPY.en.body)).toBeTruthy();
    expect(screen.getByRole("button", { name: "OK" })).toBeTruthy();
    expect(screen.queryByText(ERP_GATE_COPY.ar.title)).toBeNull();
    expect(screen.queryByRole("button", { name: "حسنًا" })).toBeNull();
    expect(updateOrderStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders the Arabic table as rtl/ar when the locale is ar", () => {
    wrap(<ErpApprovalRequiredDialog onClose={() => {}} locale="ar" />);
    expect(screen.getByText(ERP_GATE_COPY.ar.title)).toBeTruthy();
    expect(screen.getByRole("button", { name: "حسنًا" })).toBeTruthy();
    const body = screen.getByText(ERP_GATE_COPY.ar.body);
    expect(body.getAttribute("dir")).toBe("rtl");
    expect(body.getAttribute("lang")).toBe("ar");
    expect(screen.queryByText(ERP_GATE_COPY.en.title)).toBeNull();
  });

  it("opens the normal status dialog (no gate) once ERP approved, and sends the move", async () => {
    updateOrderStatus.mockResolvedValue(order({ status: "PREPARING" }));
    wrap(<OrderStatusActions order={order({ erpApproval: { status: "APPROVED", approvedAt: "2026-12-23T10:00:00Z", invoiceNumber: "INV-1" } })} />);
    fireEvent.click(startPreparing());
    expect(screen.queryByText(ERP_GATE_COPY.en.body)).toBeNull();
    expect(screen.getByLabelText("Note (visible to the customer)")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Note (visible to the customer)"), { target: { value: "Packing now" } });
    fireEvent.click(screen.getAllByRole("button", { name: /start preparing/i }).at(-1)!);
    await waitFor(() => expect(updateOrderStatus).toHaveBeenCalledWith("o1", { status: "PREPARING", note: "Packing now" }));
  });

  it("falls back to the gate dialog when the API still answers 409 ERP_ORDER_APPROVAL_REQUIRED", async () => {
    updateOrderStatus.mockRejectedValue(
      ApiError.fromBody(409, { success: false, code: "CONFLICT", error: { code: "CONFLICT", message: "x", details: { reason: "ERP_ORDER_APPROVAL_REQUIRED" } } }),
    );
    wrap(<OrderStatusActions order={order({ erpApproval: { status: "APPROVED", approvedAt: null, invoiceNumber: null } })} />);
    fireEvent.click(startPreparing());
    fireEvent.click(screen.getAllByRole("button", { name: /start preparing/i }).at(-1)!);
    expect(await screen.findByText(ERP_GATE_COPY.en.title)).toBeTruthy();
    expect(screen.getByText(ERP_GATE_COPY.en.body)).toBeTruthy();
  });

  it("labels the confirm note as customer-visible", () => {
    wrap(<OrderStatusActions order={order({ status: "PENDING", erpApproval: null })} />);
    fireEvent.click(screen.getByRole("button", { name: /confirm order/i }));
    expect(screen.getByLabelText("Note (visible to the customer)")).toBeTruthy();
    expect(screen.getByText(/shown in the customer's order tracking and sent in their notification/i)).toBeTruthy();
  });

  it("keeps the Cancellation reason wording", () => {
    wrap(<OrderStatusActions order={order({ status: "PENDING", erpApproval: null })} />);
    fireEvent.click(screen.getAllByRole("button", { name: /cancel order/i })[0]);
    // The reason is now a required selector of backend reason codes (the free-text field is the customer note).
    expect(screen.getByLabelText(/^Cancellation reason/)).toBeTruthy();
    expect(screen.getByLabelText("Note to the customer")).toBeTruthy();
  });
});

describe("ERP approval badge and card", () => {
  afterEach(() => cleanup());

  it("shows Pending Approval and Approved", () => {
    wrap(<><ErpApprovalBadge status="PENDING" /><ErpApprovalBadge status="APPROVED" /></>);
    expect(screen.getByText("Pending Approval")).toBeTruthy();
    expect(screen.getByText("Approved")).toBeTruthy();
  });

  it("shows time and invoice number only once approved", () => {
    wrap(<OrderErpApprovalCard approval={{ status: "APPROVED", approvedAt: "2026-12-23T10:00:00.000Z", invoiceNumber: "INV-77" }} />);
    expect(screen.getByText("INV-77")).toBeTruthy();
    cleanup();
    wrap(<OrderErpApprovalCard approval={{ status: "PENDING", approvedAt: null, invoiceNumber: null }} />);
    expect(screen.getByText("Pending Approval")).toBeTruthy();
    expect(screen.queryByText("Invoice number")).toBeNull();
  });
});

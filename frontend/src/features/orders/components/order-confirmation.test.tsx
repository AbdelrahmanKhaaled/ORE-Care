import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail } from "@/types/admin";

vi.mock("@/services/api/orders.api", () => ({
  savePickup: vi.fn(), createShipment: vi.fn(), syncShipmentStatus: vi.fn(), cancelShipment: vi.fn(), linkShipment: vi.fn(),
}));
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));
vi.mock("@/features/branches/hooks/use-branches", () => ({
  useBranches: () => ({ data: [{ id: "b1", name: "Main", isActive: true, isDefault: true }], isPending: false, error: null }),
  branchLabel: (branch: { name: string }) => branch.name,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { FulfillmentConfiguration } from "./fulfillment-configuration";
import { OrderItemsCard } from "./order-items-card";
import { OrderStatusActions } from "./order-status-actions";

const wrap = (node: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

const order = (over: Partial<Record<string, unknown>> = {}) => ({
  id: "order-1", orderNumber: "ORE-1", status: "PENDING", fulfillmentType: "DELIVERY", currency: "SAR",
  subtotalAmount: 100, discountAmount: 0, loyaltyDiscountAmount: 0, loyaltyPointsRedeemed: 0, loyaltyPointsEarned: 0,
  deliveryFee: 20, codFee: 0, totalAmount: 120, coupon: null, shipment: null, pickup: null, erpStatus: null, returnRequest: null,
  items: [{ id: "i1", productName: "Cream", sku: "P1", quantity: 1, unitPrice: 100, lineTotal: 100, imageUrl: null }],
  ...over,
}) as unknown as OrderDetail;

const OLD_FLOW = /shipment configuration|calculate|shipping cost|shipment reference|origin region|destination region|village|quote|calculated after/i;

describe("Admin order confirmation (no shipping quote step)", () => {
  afterEach(() => cleanup());

  it("renders no Shipment Configuration card (and no empty card) for a PENDING delivery order", () => {
    const { container } = wrap(<FulfillmentConfiguration order={order()} />);
    expect(container.innerHTML).toBe("");
    expect(screen.queryByText(OLD_FLOW)).toBeNull();
  });

  it("enables Confirm for a PENDING delivery order without any shipping quote", () => {
    wrap(<OrderStatusActions order={order() as never} />);
    const confirm = screen.getByRole("button", { name: /confirm/i });
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(OLD_FLOW)).toBeNull();
  });

  it("shows the stored amounts: Subtotal 100 / Shipping 20 / Total 120", () => {
    wrap(<OrderItemsCard order={order()} />);
    const row = (label: string) => screen.getByText(label, { selector: "dt" }).parentElement!;
    expect(within(row("Subtotal")).getByText("100 SAR")).toBeTruthy();
    expect(within(row("Shipping")).getByText("20 SAR")).toBeTruthy();
    expect(within(row("Total")).getByText("120 SAR")).toBeTruthy();
    expect(screen.queryByText(OLD_FLOW)).toBeNull();
  });

  it("shows Shipping: 0 SAR for a free-shipping order", () => {
    wrap(<OrderItemsCard order={order({ subtotalAmount: 150, deliveryFee: 0, totalAmount: 150,
      items: [{ id: "i1", productName: "Cream", sku: "P1", quantity: 1, unitPrice: 150, lineTotal: 150, imageUrl: null }] })} />);
    const shipping = screen.getByText("Shipping", { selector: "dt" }).parentElement!;
    expect(within(shipping).getByText("0 SAR")).toBeTruthy();
  });

  it("keeps the pickup branch selection for PENDING pickup orders", () => {
    wrap(<FulfillmentConfiguration order={order({ fulfillmentType: "PICKUP", deliveryFee: 0, totalAmount: 100 })} />);
    expect(screen.getByText("Pickup branch")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save pickup information" })).toBeTruthy();
  });

  it("keeps the optional Logestechs shipment panel once a carrier shipment exists", () => {
    const shipment = { id: "s", provider: "LOGESTECHS", externalId: "7001", barcode: "LGT7001", invoice: null, providerStatus: null,
      operationStatus: "SUCCEEDED", cancelStatus: null, cost: 25.5, cod: 125, trackingUrl: null };
    wrap(<FulfillmentConfiguration order={order({ status: "PREPARING", shipment, erpStatus: { status: "SUCCEEDED", attempts: 1 } })} />);
    expect(screen.getByText("Logestechs shipment")).toBeTruthy();
    expect(screen.getByText("LGT7001")).toBeTruthy();
    expect(screen.getByText(/ERP: SUCCEEDED/)).toBeTruthy();
  });

  it("still shows the ERP state of a delivery order without a carrier shipment", () => {
    wrap(<FulfillmentConfiguration order={order({ status: "CONFIRMED", erpStatus: { status: "SUCCEEDED", attempts: 1 } })} />);
    expect(screen.getByText("Delivery fulfilment")).toBeTruthy();
    expect(screen.queryByText("Logestechs shipment")).toBeNull();
  });
});

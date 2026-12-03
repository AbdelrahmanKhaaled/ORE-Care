import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail } from "@/types/admin";

const api = vi.hoisted(() => ({
  createShipment: vi.fn(), syncShipmentStatus: vi.fn(), cancelShipment: vi.fn(), linkShipment: vi.fn(),
}));
vi.mock("@/services/api/orders.api", () => api);
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));

import { ShipmentStatusPanel } from "./shipment-status-panel";

const base = { id: "order-1", fulfillmentType: "DELIVERY", status: "PREPARING" };
const shipment = (over: object) => ({ id: "s", provider: "LOGESTECHS", externalId: null, barcode: null, invoice: null, providerStatus: null,
  operationStatus: "PENDING", cost: 25.5, cod: null, trackingUrl: null, ...over });
const render_ = (order: object) => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ShipmentStatusPanel order={{ ...base, ...order } as unknown as OrderDetail} /></QueryClientProvider>);
};

describe("ShipmentStatusPanel", () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("renders nothing for pickup orders and PENDING orders", () => {
    render_({ fulfillmentType: "PICKUP", shipment: shipment({}) });
    render_({ status: "PENDING", shipment: shipment({}) });
    expect(screen.queryByText("Logestechs shipment")).toBeNull();
  });

  it("offers creation for a PREPARING order without a package and shows the provider error from the server", async () => {
    api.createShipment.mockRejectedValue(new Error("Logestechs rejected the request (HTTP 403): Invalid payload"));
    render_({ shipment: shipment({}) });
    fireEvent.click(screen.getByRole("button", { name: "Create shipment" }));
    expect((await screen.findAllByRole("alert"))[0]!.textContent).toContain("Invalid payload");
    expect(api.createShipment).toHaveBeenCalledWith("order-1");
  });

  it("shows identifiers, syncs the status and hides creation once a package exists", async () => {
    api.syncShipmentStatus.mockResolvedValue({});
    render_({ shipment: shipment({ operationStatus: "SUCCEEDED", externalId: "7001", barcode: "LGT7001", providerStatus: "CANCELLED" }) });
    expect(screen.getByText("LGT7001")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Create shipment/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
    await waitFor(() => expect(api.syncShipmentStatus).toHaveBeenCalledWith("order-1"));
  });

  it("blocks creation after an unknown outcome and links an existing package instead", async () => {
    api.linkShipment.mockResolvedValue({});
    render_({ shipment: shipment({ operationStatus: "UNKNOWN", lastError: "Logestechs request timed out" }) });
    expect(screen.queryByRole("button", { name: /Create shipment/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Logestechs identifier"), { target: { value: " LGT-9 " } });
    fireEvent.click(screen.getByRole("button", { name: "Link existing package" }));
    await waitFor(() => expect(api.linkShipment).toHaveBeenCalledWith("order-1", { barcode: "LGT-9" }));
  });
});

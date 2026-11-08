import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderDetail } from "@/types/admin";

const api = vi.hoisted(() => ({
  getShippingRegions: vi.fn(), getShippingCities: vi.fn(), getShippingVillages: vi.fn(), getPickupBranches: vi.fn(),
  getShippingParcelTypes: vi.fn(), getShippingServiceTypes: vi.fn(), getShippingVehicleTypes: vi.fn(), calculateShippingCost: vi.fn(),
}));
vi.mock("@/services/api/orders.api", () => api);
vi.mock("@/components/shared/can", () => ({ useCan: () => true }));

import { ShipmentConfiguration } from "./shipment-configuration";

const order = {
  id: "order-1", status: "PENDING", fulfillmentType: "DELIVERY", currency: "SAR", shipment: null, erpStatus: null,
  deliveryAddress: { street: "King Fahd Rd", areaName: "Olaya", cityName: "Riyadh" },
} as unknown as OrderDetail;

function renderSection(dirty = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ShipmentConfiguration order={order} onDirtyChange={dirty} /></QueryClientProvider>);
  return dirty;
}

async function pick(label: RegExp, option: RegExp, index = 0) {
  const input = screen.getAllByRole("combobox", { name: label })[index]!;
  await waitFor(() => expect((input as HTMLInputElement).disabled).toBe(false));
  fireEvent.focus(input);
  fireEvent.mouseDown(await screen.findByRole("option", { name: option }));
}

describe("ShipmentConfiguration", () => {
  beforeEach(() => {
    localStorage.clear();
    api.getShippingRegions.mockResolvedValue([{ id: 610, name: "Riyadh", arabicName: "الرياض" }, { id: 443, name: "Makkah", arabicName: null }]);
    api.getShippingCities.mockImplementation(async (regionId: number) =>
      regionId === 610 ? [{ id: 8455, name: "Central Riyadh", arabicName: null }] : [{ id: 7155, name: "Makkah City", arabicName: null }]);
    api.getShippingVillages.mockResolvedValue([{ id: 418454, name: "Al Olaya", arabicName: null }]);
    api.getPickupBranches.mockResolvedValue([]);
  });
  afterEach(cleanup);

  it("loads cities by region, villages by city, and resets children when a parent changes", async () => {
    renderSection();
    const city = screen.getByRole("combobox", { name: /^City/ });
    expect((city as HTMLInputElement).disabled).toBe(true);
    await pick(/^Region/, /Riyadh/, 0);
    await pick(/^City/, /Central Riyadh/);
    expect(api.getShippingCities).toHaveBeenCalledWith(610);
    await pick(/^Village/, /Al Olaya/);
    expect(api.getShippingVillages).toHaveBeenCalledWith(8455);
    expect((screen.getByRole("combobox", { name: /^Village/ }) as HTMLInputElement).value).toBe("Al Olaya");

    await pick(/^Region/, /Makkah/, 0);
    expect((screen.getByRole("combobox", { name: /^City/ }) as HTMLInputElement).value).toBe("");
    expect((screen.getByRole("combobox", { name: /^Village/ }) as HTMLInputElement).disabled).toBe(true);
  });

  it("filters options by Arabic or English name", async () => {
    renderSection();
    const region = screen.getAllByRole("combobox", { name: /^Region/ })[0]!;
    await waitFor(() => expect((region as HTMLInputElement).disabled).toBe(false));
    fireEvent.focus(region);
    fireEvent.change(region, { target: { value: "الرياض" } });
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(1);
  });

  it("validates before calculating and shows provider errors readably", async () => {
    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Calculate shipping cost" }));
    expect(await screen.findByText("Select the origin region")).toBeTruthy();
    expect(api.calculateShippingCost).not.toHaveBeenCalled();

    await pick(/^Origin region/, /Riyadh/);
    await pick(/^Region/, /Riyadh/, 0);
    await pick(/^City/, /Central Riyadh/);
    await pick(/^Village/, /Al Olaya/);
    api.calculateShippingCost.mockRejectedValueOnce(new Error("Logestechs rejected the request (HTTP 403): Invalid payload"));
    fireEvent.click(screen.getByRole("button", { name: "Calculate shipping cost" }));
    expect(await screen.findByText(/Invalid payload/)).toBeTruthy();
    expect(api.calculateShippingCost).toHaveBeenCalledWith("order-1", {
      originRegionId: 610, destinationRegionId: 610, destinationCityId: 8455, destinationVillageId: 418454 });
  });
});

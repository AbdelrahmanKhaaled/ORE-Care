import { describe, expect, it } from "vitest";
import type { OrderDetail, ShipmentQuote } from "@/types/admin";
import { confirmBlockedReason, EMPTY_SHIPMENT_FORM, formFromQuote, isFormDirty, toQuoteRequest } from "./shipment-quote";

const label = (id: number, name: string) => ({ id, name, arabicName: null });
const quote: ShipmentQuote = {
  status: "VALID", usable: true, quotedAt: "2026-11-08T10:00:00Z", expiresAt: "2026-11-09T10:00:00Z", currency: null, lastError: null,
  configuration: {
    request: { originRegionId: 610, destinationRegionId: 610, destinationVillageId: 418454, weight: 1.5 },
    origin: { region: label(610, "Riyadh"), branch: null },
    destination: { region: label(610, "Riyadh"), city: label(8455, "Central"), village: label(418454, "Olaya") },
    parcelType: null, serviceType: null, vehicleType: null,
  },
};
const order = (q: ShipmentQuote | null, overrides: Partial<OrderDetail> = {}) => ({
  fulfillmentType: "DELIVERY", status: "PENDING",
  shipment: q ? { quote: q } as OrderDetail["shipment"] : null, ...overrides,
}) as Pick<OrderDetail, "fulfillmentType" | "status" | "shipment">;

describe("shipment quote helpers", () => {
  it("requires the full destination hierarchy and positive measures", () => {
    const result = toQuoteRequest({ ...EMPTY_SHIPMENT_FORM, originRegionId: 610, weight: "-1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(
      ["destinationCityId", "destinationRegionId", "destinationVillageId", "weight"]);
  });

  it("builds a request without empty optional fields", () => {
    const result = toQuoteRequest(formFromQuote(quote));
    expect(result).toEqual({ ok: true, value: {
      originRegionId: 610, destinationRegionId: 610, destinationCityId: 8455, destinationVillageId: 418454, weight: 1.5 } });
  });

  it("detects changed inputs against the saved quote", () => {
    const form = formFromQuote(quote);
    expect(isFormDirty(form, quote)).toBe(false);
    expect(isFormDirty({ ...form, weight: "1.50" }, quote)).toBe(false);
    expect(isFormDirty({ ...form, destinationVillageId: 1 }, quote)).toBe(true);
    expect(isFormDirty(form, { ...quote, status: "FAILED" })).toBe(true);
  });

  it("blocks delivery confirmation without a usable, unchanged quote", () => {
    expect(confirmBlockedReason(order(null), false)).toMatch(/Calculate/);
    expect(confirmBlockedReason(order({ ...quote, status: "FAILED" }), false)).toMatch(/Calculate/);
    expect(confirmBlockedReason(order({ ...quote, usable: false }), false)).toMatch(/expired/);
    expect(confirmBlockedReason(order(quote), true)).toMatch(/changed/);
    expect(confirmBlockedReason(order(quote), false)).toBeUndefined();
  });

  it("never blocks pickup orders or non-pending orders", () => {
    expect(confirmBlockedReason(order(null, { fulfillmentType: "PICKUP" }), true)).toBeUndefined();
    expect(confirmBlockedReason(order(null, { status: "CONFIRMED" }), true)).toBeUndefined();
  });
});

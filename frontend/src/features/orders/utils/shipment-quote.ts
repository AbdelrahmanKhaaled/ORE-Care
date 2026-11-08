import type { OrderDetail, ShipmentQuote, ShipmentQuoteRequest } from "@/types/admin";

/** Dashboard form state. Provider IDs are Logestechs IDs, never ORE Care address IDs. */
export interface ShipmentForm {
  originBranchId: string;
  originRegionId: number | null;
  destinationRegionId: number | null;
  destinationCityId: number | null;
  destinationVillageId: number | null;
  parcelTypeId: number | null;
  serviceTypeId: number | null;
  vehicleTypeId: number | null;
  weight: string;
  length: string;
  width: string;
  depth: string;
}

export const EMPTY_SHIPMENT_FORM: ShipmentForm = {
  originBranchId: "", originRegionId: null, destinationRegionId: null, destinationCityId: null, destinationVillageId: null,
  parcelTypeId: null, serviceTypeId: null, vehicleTypeId: null, weight: "", length: "", width: "", depth: "",
};

const MEASURES = ["weight", "length", "width", "depth"] as const;

/** Restores the inputs behind the last saved quote, so the section reopens exactly as it was quoted. */
export function formFromQuote(quote: ShipmentQuote | null | undefined, fallback: Partial<ShipmentForm> = {}): ShipmentForm {
  const config = quote?.configuration;
  if (!config) return { ...EMPTY_SHIPMENT_FORM, ...fallback };
  const request = config.request;
  return {
    originBranchId: config.origin.branch?.id ?? "",
    originRegionId: request.originRegionId,
    destinationRegionId: request.destinationRegionId,
    destinationCityId: config.destination.city.id,
    destinationVillageId: request.destinationVillageId,
    parcelTypeId: request.parcelTypeId ?? null,
    serviceTypeId: request.serviceTypeId ?? null,
    vehicleTypeId: request.vehicleTypeId ?? null,
    weight: request.weight?.toString() ?? "",
    length: request.length?.toString() ?? "",
    width: request.width?.toString() ?? "",
    depth: request.depth?.toString() ?? "",
  };
}

export type QuoteRequestResult =
  | { ok: true; value: ShipmentQuoteRequest }
  | { ok: false; errors: Partial<Record<keyof ShipmentForm, string>> };

export function toQuoteRequest(form: ShipmentForm): QuoteRequestResult {
  const errors: Partial<Record<keyof ShipmentForm, string>> = {};
  if (!form.originRegionId) errors.originRegionId = "Select the origin region";
  if (!form.destinationRegionId) errors.destinationRegionId = "Select the destination region";
  if (!form.destinationCityId) errors.destinationCityId = "Select the destination city";
  if (!form.destinationVillageId) errors.destinationVillageId = "Select the destination village";
  const measures: Partial<Record<(typeof MEASURES)[number], number>> = {};
  for (const key of MEASURES) {
    const raw = form[key].trim();
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || value > 100_000) errors[key] = "Enter a positive number";
    else measures[key] = value;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ...(form.originBranchId && { originBranchId: form.originBranchId }),
      originRegionId: form.originRegionId!,
      destinationRegionId: form.destinationRegionId!,
      destinationCityId: form.destinationCityId!,
      destinationVillageId: form.destinationVillageId!,
      ...(form.parcelTypeId && { parcelTypeId: form.parcelTypeId }),
      ...(form.serviceTypeId && { serviceTypeId: form.serviceTypeId }),
      ...(form.vehicleTypeId && { vehicleTypeId: form.vehicleTypeId }),
      ...measures,
    },
  };
}

/** True when the form no longer matches the inputs of the saved successful quote. */
export function isFormDirty(form: ShipmentForm, quote: ShipmentQuote | null | undefined): boolean {
  if (!quote || quote.status !== "VALID" || !quote.configuration) return true;
  const saved = formFromQuote(quote);
  return (Object.keys(saved) as Array<keyof ShipmentForm>).some((key) => normalize(saved[key]) !== normalize(form[key]));
}

const normalize = (value: string | number | null) => {
  if (value === null || value === "") return "";
  const asNumber = Number(value);
  return Number.isFinite(asNumber) && String(value).trim() !== "" ? String(asNumber) : String(value);
};

/** Why the Confirm action must stay disabled, or undefined when it may proceed. */
export function confirmBlockedReason(order: Pick<OrderDetail, "fulfillmentType" | "status" | "shipment">, dirty: boolean): string | undefined {
  if (order.fulfillmentType !== "DELIVERY" || order.status !== "PENDING") return undefined;
  const quote = order.shipment?.quote;
  if (!quote || quote.status !== "VALID") return "Calculate the shipping cost before confirming this order.";
  if (!quote.usable) return "The shipping quote has expired. Recalculate the shipping cost before confirming.";
  if (dirty) return "Shipment details changed. Recalculate the shipping cost before confirming.";
  return undefined;
}

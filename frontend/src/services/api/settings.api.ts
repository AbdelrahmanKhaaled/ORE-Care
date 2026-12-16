import { get, patch } from "./client";
import type { ShippingSettings } from "@/types/admin";

/** Either field may be omitted; the backend keeps its current value. */
export interface ShippingSettingsInput {
  shippingFee?: number;
  freeShippingThreshold?: number;
}

export async function getShippingSettings(): Promise<ShippingSettings> {
  return get<ShippingSettings>("/admin/settings/shipping");
}

export async function updateShippingSettings(input: ShippingSettingsInput): Promise<ShippingSettings> {
  return patch<ShippingSettings>("/admin/settings/shipping", input);
}

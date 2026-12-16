/** `app_settings.key` of the shipping configuration. */
export const SHIPPING_SETTINGS_KEY = 'shipping_settings';

/**
 * The initial shipping configuration (SAR). The same values are inserted by migration
 * 20261216120000_shipping_settings; after that the stored, admin-edited row is authoritative. These values are used only
 * while no row exists; the shipping calculation itself never reads them.
 */
export const DEFAULT_SHIPPING_SETTINGS = Object.freeze({ shippingFee: 20, freeShippingThreshold: 150 });

/** Shape stored in `app_settings.value` (amounts in SAR, at most 2 decimals). */
export interface StoredShippingSettings {
  shippingFee: number;
  freeShippingThreshold: number;
}

export interface ShippingSettingsResponse {
  shippingFee: number;
  freeShippingThreshold: number;
  currency: string;
  /** Always ALL_REGIONS in this phase: one rule for every delivery address. */
  scope: 'ALL_REGIONS';
  /** False while the defaults are served because no row was stored yet. */
  isConfigured: boolean;
  updatedAt: Date | null;
  updatedBy: { id: string; fullName: string } | null;
}

export interface UpdateShippingSettingsInput {
  shippingFee?: number;
  freeShippingThreshold?: number;
}

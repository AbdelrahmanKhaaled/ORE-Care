import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { AppSettingRecord, SettingsRepository } from './settings.repository.js';
import {
  calculateShipping,
  type ShippingPolicy,
  type ShippingPricer,
  type ShippingPricingInput,
  type ShippingQuote,
} from './shipping-pricing.js';
import {
  DEFAULT_SHIPPING_SETTINGS,
  SHIPPING_SETTINGS_KEY,
  type ShippingSettingsResponse,
  type StoredShippingSettings,
  type UpdateShippingSettingsInput,
} from './shipping-settings.types.js';

const toCents = (amount: number) => Math.round(amount * 100);
const fromCents = (cents: number) => cents / 100;

/**
 * The admin-editable shipping configuration, stored in `app_settings` under `shipping_settings`.
 *
 * It is read from the database on every checkout (one primary-key lookup) and never cached in process memory, so an
 * administrator's change applies to the next preview / order on every application instance at once, with no restart.
 * Orders persist the fee they were charged (`orders.delivery_fee`), so a change never alters an existing order.
 */
export class ShippingSettingsService implements ShippingPricer {
  constructor(
    private readonly repository: SettingsRepository,
    private readonly auditService?: AuditService,
  ) {}

  async getSettings(): Promise<ShippingSettingsResponse> {
    return toResponse(await this.repository.find(SHIPPING_SETTINGS_KEY));
  }

  /** The current policy in cents. */
  async getPolicy(): Promise<ShippingPolicy> {
    const { shippingFee, freeShippingThreshold } = readStored(await this.repository.find(SHIPPING_SETTINGS_KEY));
    return { shippingFeeCents: toCents(shippingFee), freeShippingThresholdCents: toCents(freeShippingThreshold) };
  }

  async quote(input: ShippingPricingInput): Promise<ShippingQuote> {
    return calculateShipping(input, await this.getPolicy());
  }

  /**
   * Partial update: an omitted field keeps its current value. The row is locked for the read-merge-write, so two
   * administrators saving different fields at the same time cannot overwrite each other's change.
   */
  async updateSettings(input: UpdateShippingSettingsInput, audit: AuditActorContext): Promise<ShippingSettingsResponse> {
    const { previous, saved } = await this.repository.runInTransaction(async (tx) => {
      await this.repository.lock(SHIPPING_SETTINGS_KEY, audit.adminId, tx);
      const current = readStored(await this.repository.find(SHIPPING_SETTINGS_KEY, tx));
      const next: StoredShippingSettings = {
        shippingFee: normalize(input.shippingFee ?? current.shippingFee),
        freeShippingThreshold: normalize(input.freeShippingThreshold ?? current.freeShippingThreshold),
      };
      const record = await this.repository.save(SHIPPING_SETTINGS_KEY, { ...next }, audit.adminId, tx);
      return { previous: current, saved: record };
    });

    const response = toResponse(saved);
    await this.auditService?.log({
      ...audit,
      action: 'SHIPPING_SETTINGS_UPDATED',
      module: 'SETTINGS',
      entityType: 'AppSetting',
      entityId: SHIPPING_SETTINGS_KEY,
      oldValue: { ...previous, currency: STORE_CURRENCY },
      newValue: { shippingFee: response.shippingFee, freeShippingThreshold: response.freeShippingThreshold, currency: STORE_CURRENCY },
    });
    return response;
  }
}

/** Two decimals, no float noise (e.g. 19.999999999 -> 20). */
function normalize(amount: number): number {
  return fromCents(toCents(amount));
}

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/**
 * The stored values, or the initial defaults while no row exists. A row that exists but is malformed (only possible
 * through a manual database edit) stops checkout rather than charging an unknown amount.
 */
function readStored(record: AppSettingRecord | null): StoredShippingSettings {
  if (!record) return { ...DEFAULT_SHIPPING_SETTINGS };
  const value = record.value as Record<string, unknown> | null;
  const shippingFee = value?.shippingFee;
  const freeShippingThreshold = value?.freeShippingThreshold;
  if (!isAmount(shippingFee) || !isAmount(freeShippingThreshold)) {
    logger.error(`app_settings.${SHIPPING_SETTINGS_KEY} is malformed; shipping cannot be priced`);
    throw AppError.serviceUnavailable('Shipping settings are invalid. Please contact support.', { reason: 'SHIPPING_SETTINGS_INVALID' });
  }
  return { shippingFee: normalize(shippingFee), freeShippingThreshold: normalize(freeShippingThreshold) };
}

function toResponse(record: AppSettingRecord | null): ShippingSettingsResponse {
  const stored = readStored(record);
  return {
    ...stored,
    currency: STORE_CURRENCY,
    scope: 'ALL_REGIONS',
    isConfigured: record !== null,
    updatedAt: record?.updatedAt ?? null,
    updatedBy: record?.updatedByUser ? { id: record.updatedByUser.id, fullName: record.updatedByUser.fullName } : null,
  };
}

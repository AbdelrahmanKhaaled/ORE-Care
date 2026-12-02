import { createHash } from 'node:crypto';
import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import { normalizeShipmentReference, SHIPMENT_REFERENCE_MESSAGE } from '../../common/utils/shipment-reference.js';
import { isErpBranchId } from './inbuco.order-payload.js';
import type { LogestechsClient, ShippingCostRequest, ShippingOption } from './logestechs.client.js';

export const SHIPPING_PROVIDER = 'LOGESTECHS';
const DEFAULT_QUOTE_TTL_MINUTES = 24 * 60;

/** How long a VALID quote may back a confirmation. Configurable with LOGESTECHS_QUOTE_TTL_MINUTES. */
export function quoteTtlMs(): number {
  const minutes = Number(process.env.LOGESTECHS_QUOTE_TTL_MINUTES);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_QUOTE_TTL_MINUTES) * 60_000;
}

interface QuoteFields {
  orderId: string;
  provider: string;
  quoteStatus: string | null;
  quotedAt: Date | null;
  cost: unknown;
  quoteFingerprint: string | null;
  configuration: unknown;
}

/** Ownership + status + freshness + integrity. A quote is never transferable between orders. */
export function isQuoteUsable(shipment: QuoteFields | null | undefined, orderId: string, now = Date.now()): boolean {
  if (!shipment || shipment.orderId !== orderId || shipment.provider !== SHIPPING_PROVIDER) return false;
  if (shipment.quoteStatus !== 'VALID' || shipment.cost === null || shipment.cost === undefined || !shipment.quotedAt) return false;
  if (now - new Date(shipment.quotedAt).getTime() > quoteTtlMs()) return false;
  const request = (shipment.configuration as { request?: ShippingCostRequest } | null)?.request;
  return !!request && shipment.quoteFingerprint === fingerprint(request);
}

export function quoteExpiresAt(quotedAt: Date | string | null): Date | null {
  return quotedAt ? new Date(new Date(quotedAt).getTime() + quoteTtlMs()) : null;
}

/** The shipping branch chosen when the quote was calculated (stored in the quote configuration). */
export function shippingBranchIdOf(shipment: { configuration: unknown } | null | undefined): string | null {
  const id = (shipment?.configuration as { origin?: { branch?: { id?: unknown } | null } } | null)?.origin?.branch?.id;
  return typeof id === 'string' && id ? id : null;
}

export interface ShipmentQuoteInput {
  /** Required: the INBUCO branch the order ships from (sent to INBUCO as branch_id). */
  originBranchId: string;
  /** Required: 4 letters + 4 digits (e.g. ABCD1234). */
  shipmentReference: string;
  originRegionId: number;
  destinationRegionId: number;
  destinationCityId: number;
  destinationVillageId: number;
  parcelTypeId?: number;
  serviceTypeId?: number;
  vehicleTypeId?: number;
  weight?: number;
  length?: number;
  width?: number;
  depth?: number;
}

/** Stable key order so the same inputs always hash the same. */
function fingerprint(request: ShippingCostRequest): string {
  const ordered = Object.fromEntries(Object.entries(request).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

const label = (option: ShippingOption) => ({ id: option.id, name: option.name, arabicName: option.arabicName });
const FROZEN_ERP = ['PROCESSING', 'SUCCEEDED', 'UNKNOWN'];

export class ShippingQuoteService {
  private readonly inFlight = new Set<string>();

  constructor(private readonly db: PrismaClient, private readonly client: LogestechsClient) {}

  async calculate(orderId: string, input: ShipmentQuoteInput, actorId: string) {
    const order = await this.db.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, fulfillmentType: true } });
    if (!order) throw AppError.notFound('Order not found');
    if (order.fulfillmentType !== 'DELIVERY') throw AppError.badRequest('Pickup orders do not require shipping quotes');
    if (order.status !== 'PENDING') throw AppError.conflict('Shipping can only be quoted while the order is PENDING');
    if (this.inFlight.has(orderId)) throw AppError.conflict('A shipping cost calculation is already running for this order');
    this.inFlight.add(orderId);
    try {
      await this.assertConfigurable(this.db, orderId);
      const reference = normalizeShipmentReference(input.shipmentReference);
      if (!reference) throw AppError.badRequest(SHIPMENT_REFERENCE_MESSAGE, { field: 'shipmentReference' });
      let configuration: Record<string, unknown> | undefined;
      try {
        const resolved = await this.resolve(input);
        configuration = { ...resolved.configuration, calculatedBy: actorId };
        const result = await this.client.calculateCost(resolved.request);
        await this.persist(orderId, {
          quoteStatus: 'VALID', cost: result.cost, quotedAt: new Date(), quoteFingerprint: fingerprint(resolved.request),
          quoteResponse: result.raw as object, quoteCurrency: result.currency, configuration, reference, lastError: null,
        });
        logger.info(`Shipping quote stored for order ${orderId}`);
      } catch (error) {
        // A failed attempt must never leave an earlier quote usable for different inputs.
        const message = error instanceof AppError ? error.message : 'Unexpected shipping quote failure';
        await this.persist(orderId, {
          quoteStatus: 'FAILED', cost: null, quotedAt: null, quoteFingerprint: null, quoteResponse: Prisma.DbNull, quoteCurrency: null,
          ...(configuration && { configuration }), reference, lastError: message.slice(0, 500),
        }).catch(() => logger.warn(`Could not record failed shipping quote for order ${orderId}`));
        throw error;
      }
    } finally {
      this.inFlight.delete(orderId);
    }
  }

  /** Every submitted provider ID is checked against the provider's own lists and hierarchy. */
  private async resolve(input: ShipmentQuoteInput) {
    const regions = await this.client.regions();
    const origin = regions.find((region) => region.id === input.originRegionId);
    if (!origin) throw AppError.badRequest('Origin region is not configured in Logestechs', { field: 'originRegionId' });
    const destination = regions.find((region) => region.id === input.destinationRegionId);
    if (!destination) throw AppError.badRequest('Destination region is not configured in Logestechs', { field: 'destinationRegionId' });
    const city = (await this.client.citiesOfRegion(destination.id)).find((item) => item.id === input.destinationCityId);
    if (!city) throw AppError.badRequest('Destination city does not belong to the selected region', { field: 'destinationCityId' });
    const village = (await this.client.villagesOfCity(city.id)).find((item) => item.id === input.destinationVillageId);
    if (!village) throw AppError.badRequest('Destination village does not belong to the selected city', { field: 'destinationVillageId' });

    const pick = async (id: number | undefined, list: () => Promise<ShippingOption[]>, field: string, name: string) => {
      if (id === undefined) return undefined;
      const found = (await list()).find((item) => item.id === id);
      if (!found) throw AppError.badRequest(`${name} is not offered by Logestechs`, { field });
      return found;
    };
    const parcelType = await pick(input.parcelTypeId, () => this.client.parcelTypes(), 'parcelTypeId', 'Parcel type');
    const serviceType = await pick(input.serviceTypeId, () => this.client.serviceTypes(), 'serviceTypeId', 'Service type');
    const vehicleType = await pick(input.vehicleTypeId, () => this.client.vehicleTypes(), 'vehicleTypeId', 'Vehicle type');

    const branch = await this.db.branch.findFirst({ where: { id: input.originBranchId, isActive: true, deletedAt: null },
      select: { id: true, name: true, addressLine: true, erpExternalId: true } });
    if (!branch) throw AppError.badRequest('The selected shipping branch does not exist or is not active', { field: 'originBranchId' });
    if (!isErpBranchId(branch.erpExternalId)) {
      throw AppError.badRequest('The selected shipping branch has no INBUCO branch id', { field: 'originBranchId' });
    }

    const request: ShippingCostRequest = {
      originRegionId: origin.id, destinationRegionId: destination.id, destinationVillageId: village.id,
      ...(parcelType && { parcelTypeId: parcelType.id }),
      ...(serviceType && { serviceTypeId: serviceType.id }),
      ...(vehicleType && { vehicleTypeId: vehicleType.id }),
      ...(input.weight !== undefined && { weight: input.weight }),
      ...(input.length !== undefined && { length: input.length }),
      ...(input.width !== undefined && { width: input.width }),
      ...(input.depth !== undefined && { depth: input.depth }),
    };
    return {
      request,
      configuration: {
        request,
        origin: { region: label(origin), branch: { id: branch.id, name: branch.name, addressLine: branch.addressLine, erpExternalId: branch.erpExternalId } },
        destination: { region: label(destination), city: label(city), village: label(village) },
        parcelType: parcelType ? label(parcelType) : null,
        serviceType: serviceType ? label(serviceType) : null,
        vehicleType: vehicleType ? label(vehicleType) : null,
      },
    };
  }

  private async assertConfigurable(db: Pick<PrismaClient, 'erpOrderSubmission' | 'shipment'>, orderId: string) {
    const erp = await db.erpOrderSubmission.findUnique({ where: { orderId } });
    if (erp && FROZEN_ERP.includes(erp.status)) {
      throw AppError.conflict('Shipping is frozen while ERP submission is in progress or accepted');
    }
    const shipment = await db.shipment.findUnique({ where: { orderId } });
    if (shipment && (shipment.operationStatus !== 'PENDING' || shipment.externalId || shipment.barcode || shipment.invoice)) {
      throw AppError.conflict('A Logestechs shipment already exists for this order; its quote can no longer change');
    }
  }

  /** Serialized on the order row with confirmation, so a quote cannot change mid-confirmation. */
  private async persist(orderId: string, data: Record<string, unknown>) {
    await this.db.$transaction(async (tx) => {
      const locked = await tx.order.updateMany({ where: { id: orderId, status: 'PENDING' }, data: { status: 'PENDING' } });
      if (!locked.count) throw AppError.conflict('Shipping can only be quoted while the order is PENDING');
      await this.assertConfigurable(tx, orderId);
      await tx.shipment.upsert({
        where: { orderId },
        create: { id: generateUuidV7(), orderId, provider: SHIPPING_PROVIDER, operationStatus: 'PENDING', ...data },
        update: data,
      });
    });
  }
}

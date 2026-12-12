import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { orderDetailSelect, type OrderDetail } from '../orders/orders.repository.js';
import {
  extractPackageIdentifiers,
  extractProviderStatus,
  pickIdentifier,
  type CreatePackageRequest,
  type LogestechsClient,
  type PackageIdentifier,
  type PackageIdentifiers,
  type ProviderStatusKey,
} from './logestechs.client.js';
import { SHIPPING_PROVIDER } from './shipping-quote.service.js';

type Db = PrismaClient;
type ShipmentRow = NonNullable<OrderDetail['shipment']>;

/** The only status the cancel description names as cancellable ("pending ... dispatcher assignment"). */
export const CANCELLABLE_PROVIDER_STATUS: ProviderStatusKey = 'APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER';
/** Provider statuses after which polling is pointless (the package is closed on the provider side). */
const FINAL_PROVIDER_STATUSES: string[] = ['CANCELLED', 'COMPLETED', 'DELIVERED_TO_SENDER', 'RETURNED_BY_RECIPIENT'];

/** Shipment creation executes real provider packages: it stays off until the create response is verified on the test server. */
export function shipmentCreationEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.LOGESTECHS_SHIPMENT_CREATION_ENABLED?.trim().toLowerCase() === 'true';
}

/** What ShipmentService needs from the order domain: the one clearly supported provider status mapping. */
export interface ProviderDeliveryHandler {
  applyProviderDelivery(orderId: string): Promise<unknown>;
}

export interface ShipmentCancelHook {
  cancelForOrder(orderId: string): Promise<'NO_SHIPMENT' | 'ALREADY_CANCELLED' | 'CANCELLED'>;
}

export type StatusSyncResult = { providerStatus: string | null; recognized: boolean; orderStatusChanged: boolean };

const asJson = (value: unknown) => value as Prisma.InputJsonValue;
const errorMessage = (error: unknown, fallback: string) => (error instanceof AppError ? error.message : fallback).slice(0, 500);
const outcomeOf = (error: unknown) => (error instanceof AppError ? (error.details as { outcome?: string } | undefined)?.outcome : undefined);
const idsOf = (shipment: Pick<ShipmentRow, 'externalId' | 'barcode' | 'invoice'>): Partial<PackageIdentifiers> =>
  ({ id: shipment.externalId, barcode: shipment.barcode, invoice: shipment.invoice });
const hasIds = (shipment: Pick<ShipmentRow, 'externalId' | 'barcode' | 'invoice'>) => pickIdentifier(idsOf(shipment)) !== null;

interface QuoteConfiguration {
  destination?: { city?: { id?: number }; village?: { id?: number } };
  parcelType?: { id?: number } | null;
  serviceType?: { id?: number } | null;
  vehicleType?: { id?: number } | null;
}

/**
 * Maps a PREPARING, INBUCO-confirmed DELIVERY order to the documented POST /packages body. Every value comes from stored
 * order data or from the provider IDs persisted with the accepted quote; nothing is defaulted or invented.
 */
export function buildCreatePackageRequest(order: OrderDetail): CreatePackageRequest {
  const delivery = order.delivery;
  if (!delivery) throw AppError.badRequest('The order has no delivery address', { reason: 'MISSING_DELIVERY_ADDRESS' });
  const payment = order.payments[0];
  if (payment?.method !== 'CASH_ON_DELIVERY') {
    // The collection documents only shipmentType "COD"; prepaid shipments need a provider-confirmed value (Paymob phase).
    throw AppError.conflict('Only cash-on-delivery orders can be shipped: Logestechs documents no shipmentType for prepaid orders',
      { reason: 'UNSUPPORTED_SHIPMENT_TYPE' });
  }
  const config = (order.shipment?.configuration ?? {}) as QuoteConfiguration;
  const cityId = config.destination?.city?.id;
  const villageId = config.destination?.village?.id;
  if (!Number.isInteger(cityId) || !Number.isInteger(villageId)) {
    throw AppError.badRequest('The accepted quote holds no Logestechs destination city/village; recalculate the shipping cost',
      { reason: 'MISSING_PROVIDER_ADDRESS' });
  }
  const addressLine1 = [delivery.street, delivery.building, delivery.floor && `Floor ${delivery.floor}`,
    delivery.apartment && `Apartment ${delivery.apartment}`, delivery.landmark].filter(Boolean).join(', ');
  const pkg = {
    ...(config.parcelType?.id && { parcelTypeId: config.parcelType.id }),
    ...(config.vehicleType?.id && { vehicleTypeId: config.vehicleType.id }),
    ...(config.serviceType?.id && { serviceTypeId: config.serviceType.id }),
  };
  return {
    receiverName: delivery.recipientName,
    receiverPhone: delivery.recipientPhone,
    shipmentType: 'COD',
    // Cash the courier collects: the stored order total (items - discounts + shipping + COD fee).
    cod: Math.round(Number(order.totalAmount) * 100) / 100,
    destinationAddress: { addressLine1, cityId: cityId!, villageId: villageId! },
    ...(Object.keys(pkg).length > 0 && { pkg }),
  };
}

export class ShipmentService {
  private orders: ProviderDeliveryHandler | null = null;

  constructor(private readonly db: Db, private readonly client: LogestechsClient) {}

  /** Late-bound because the orders service itself depends on the cancellation hook. */
  attachOrders(orders: ProviderDeliveryHandler): void {
    this.orders = orders;
  }

  /**
   * Creates the Logestechs package for an order. Idempotent: an order with a persisted package returns it unchanged, an
   * attempt in flight or with an unknown outcome is never repeated. The package is only requested for a delivery order
   * that is PREPARING (INBUCO confirmed) with an INBUCO-accepted submission and a valid persisted quote.
   */
  async createForOrder(orderId: string, actorId: string | null): Promise<{ created: boolean }> {
    if (!shipmentCreationEnabled()) {
      throw AppError.conflict('Logestechs shipment creation is disabled; set LOGESTECHS_SHIPMENT_CREATION_ENABLED=true after the provider response is verified',
        { reason: 'SHIPMENT_CREATION_DISABLED' });
    }
    const claimed = await this.db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId }, select: orderDetailSelect });
      if (!order) throw AppError.notFound('Order not found');
      if (order.fulfillmentType !== 'DELIVERY') throw AppError.badRequest('Pickup orders do not use Logestechs shipments', { reason: 'PICKUP_ORDER' });
      if (order.status !== 'PREPARING') {
        throw AppError.conflict('A shipment can only be created for a PREPARING order', { reason: 'ORDER_NOT_PREPARING', status: order.status });
      }
      if (order.erpSubmission?.status !== 'SUCCEEDED') {
        throw AppError.conflict('INBUCO has not accepted this order', { reason: 'ERP_NOT_CONFIRMED' });
      }
      const shipment = order.shipment;
      if (!shipment || shipment.quoteStatus !== 'VALID' || shipment.cost === null) {
        throw AppError.conflict('The order has no persisted Logestechs shipping quote', { reason: 'MISSING_SHIPPING_QUOTE' });
      }
      if (shipment.operationStatus === 'SUCCEEDED' && hasIds(shipment)) return null; // already created: never duplicate
      if (shipment.operationStatus === 'PROCESSING') throw AppError.conflict('Shipment creation is already in progress', { reason: 'SHIPMENT_IN_PROGRESS' });
      if (shipment.operationStatus === 'UNKNOWN' || shipment.operationStatus === 'SUCCEEDED') {
        throw AppError.conflict('A previous creation attempt has an unknown outcome and a package may exist at Logestechs. Link the existing package instead of creating another',
          { reason: 'SHIPMENT_NEEDS_RECONCILIATION' });
      }
      if (shipment.cancelStatus === 'SUCCEEDED') throw AppError.conflict('The Logestechs shipment of this order was cancelled', { reason: 'SHIPMENT_CANCELLED' });
      const body = buildCreatePackageRequest(order);
      // Compare-and-swap on the observed state so two callers cannot both claim the attempt.
      const claim = await tx.shipment.updateMany({
        where: { orderId, operationStatus: shipment.operationStatus },
        data: { operationStatus: 'PROCESSING', createAttempts: { increment: 1 }, createRequest: asJson(body), lastError: null, cod: body.cod },
      });
      if (!claim.count) throw AppError.conflict('Shipment creation is already in progress', { reason: 'SHIPMENT_IN_PROGRESS' });
      return body;
    });
    if (!claimed) return { created: false };

    let raw: unknown;
    try {
      raw = await this.client.createPackage(claimed);
    } catch (error) {
      // Only an explicit 4xx rejection is FAILED (retryable). Timeouts, network errors, 5xx and unreadable answers may
      // have created a package, so they are UNKNOWN and block automatic retries.
      // Conditional on PROCESSING: a late failure must not overwrite an administrator's reconciliation.
      await this.db.shipment.updateMany({ where: { orderId, operationStatus: 'PROCESSING' }, data: {
        operationStatus: outcomeOf(error) === 'FAILED' ? 'FAILED' : 'UNKNOWN', lastError: errorMessage(error, 'Unexpected Logestechs creation failure') } });
      logger.warn(`Logestechs shipment creation failed for order ${orderId} (actor ${actorId ?? 'system'})`);
      throw error;
    }
    const ids = extractPackageIdentifiers(raw);
    if (!ids) {
      await this.db.shipment.updateMany({ where: { orderId, operationStatus: 'PROCESSING' }, data: {
        operationStatus: 'UNKNOWN', createResponse: asJson(raw),
        lastError: 'Logestechs answered without a package id, barcode or invoice; the package must be linked manually' } });
      throw AppError.serviceUnavailable('Logestechs answered without a package identifier; the shipment was not recorded as created', { outcome: 'UNKNOWN' });
    }
    try {
      await this.db.shipment.update({ where: { orderId }, data: {
        operationStatus: 'SUCCEEDED', externalId: ids.id, barcode: ids.barcode, invoice: ids.invoice, createResponse: asJson(raw),
        providerCreatedAt: new Date(), providerStatus: extractProviderStatus(raw), lastError: null } });
    } catch (error) {
      // e.g. unique violation: the identifier already belongs to another shipment. Keep the provider answer for reconciliation.
      await this.db.shipment.update({ where: { orderId }, data: { operationStatus: 'UNKNOWN', createResponse: asJson(raw),
        lastError: 'Logestechs created a package whose identifiers could not be stored; reconcile it manually' } }).catch(() => undefined);
      throw error;
    }
    logger.info(`Logestechs shipment created for order ${orderId}`);
    return { created: true };
  }

  /**
   * Admin reconciliation for a creation attempt whose outcome is unknown: the admin supplies the id/barcode/invoice shown in
   * Logestechs and ORE CARE verifies it through the documented status endpoint before linking it to the order.
   */
  async linkExisting(orderId: string, identifier: PackageIdentifier): Promise<void> {
    const shipment = await this.db.shipment.findUnique({ where: { orderId } });
    if (!shipment) throw AppError.notFound('The order has no shipment record');
    if (shipment.operationStatus === 'SUCCEEDED' && hasIds(shipment)) throw AppError.conflict('A shipment is already linked to this order');
    if (shipment.operationStatus !== 'UNKNOWN' && shipment.operationStatus !== 'FAILED') {
      throw AppError.conflict('Only a shipment with an unknown or failed creation can be linked', { reason: 'NOTHING_TO_RECONCILE' });
    }
    const raw = await this.client.packageStatus(identifier); // 4xx/5xx/timeouts propagate: nothing is linked on failure
    const ids = { id: 'id' in identifier ? identifier.id : null, barcode: 'barcode' in identifier ? identifier.barcode : null,
      invoice: 'invoice' in identifier ? identifier.invoice : null };
    try {
      await this.db.shipment.update({ where: { orderId }, data: {
        operationStatus: 'SUCCEEDED', externalId: ids.id, barcode: ids.barcode, invoice: ids.invoice, lastError: null,
        providerStatus: extractProviderStatus(raw) ?? shipment.providerStatus, statusResponse: asJson(raw), statusSyncedAt: new Date() } });
    } catch {
      throw AppError.conflict('That Logestechs package is already linked to another order', { reason: 'PACKAGE_ALREADY_LINKED' });
    }
  }

  /** GET /packages/status for the persisted identifier; stores the answer and applies the one supported mapping. */
  async syncStatus(orderId: string): Promise<StatusSyncResult> {
    const shipment = await this.db.shipment.findUnique({ where: { orderId } });
    if (!shipment || shipment.operationStatus !== 'SUCCEEDED' || !hasIds(shipment)) {
      throw AppError.conflict('The order has no Logestechs shipment to track', { reason: 'NO_SHIPMENT' });
    }
    const raw = await this.client.packageStatus(pickIdentifier(idsOf(shipment))!);
    const status = extractProviderStatus(raw);
    // An unrecognized answer is stored for administrators; the previous provider status is kept, never replaced by a guess.
    await this.db.shipment.update({ where: { orderId }, data: {
      statusResponse: asJson(raw), statusSyncedAt: new Date(), ...(status && { providerStatus: status }) } });
    let orderStatusChanged = false;
    if (status === 'DELIVERED_TO_RECIPIENT' && this.orders) {
      const order = await this.db.order.findUnique({ where: { id: orderId }, select: { status: true } });
      // Existing lifecycle: only an order the admin dispatched (OUT_FOR_DELIVERY) can be delivered.
      if (order?.status === 'OUT_FOR_DELIVERY') {
        await this.orders.applyProviderDelivery(orderId);
        orderStatusChanged = true;
      }
    }
    return { providerStatus: status ?? shipment.providerStatus, recognized: status !== null, orderStatusChanged };
  }

  /** Polls active shipments (used by the optional scheduler). A failing shipment never stops the others. */
  async syncActive(limit = 50): Promise<{ checked: number; failed: number }> {
    const rows = await this.db.shipment.findMany({ where: { provider: SHIPPING_PROVIDER, operationStatus: 'SUCCEEDED', cancelStatus: null }, take: limit });
    let checked = 0; let failed = 0;
    for (const row of rows) {
      if (!hasIds(row) || (row.providerStatus && FINAL_PROVIDER_STATUSES.includes(row.providerStatus))) continue;
      const order = await this.db.order.findUnique({ where: { id: row.orderId }, select: { status: true } });
      if (!order || !['PREPARING', 'OUT_FOR_DELIVERY'].includes(order.status)) continue;
      checked += 1;
      await this.syncStatus(row.orderId).catch((error: unknown) => { failed += 1; logger.warn(`Logestechs status sync failed for order ${row.orderId}: ${errorMessage(error, 'unexpected error')}`); });
    }
    return { checked, failed };
  }

  /**
   * Cancels the provider package of an order before the order itself is cancelled. NO_SHIPMENT lets the caller proceed.
   * Eligibility is the provider's (only packages awaiting care approval/dispatcher assignment): a known later status is
   * refused locally without a call, otherwise the provider decides and its rejection is surfaced with local state intact.
   */
  async cancelForOrder(orderId: string): Promise<'NO_SHIPMENT' | 'ALREADY_CANCELLED' | 'CANCELLED'> {
    const shipment = await this.db.shipment.findUnique({ where: { orderId } });
    if (!shipment || (shipment.operationStatus === 'PENDING' && shipment.createAttempts === 0)) return 'NO_SHIPMENT';
    if (shipment.cancelStatus === 'SUCCEEDED' || shipment.providerStatus === 'CANCELLED') return 'ALREADY_CANCELLED';
    if (!(shipment.operationStatus === 'SUCCEEDED' && hasIds(shipment))) {
      if (shipment.operationStatus === 'FAILED') return 'NO_SHIPMENT'; // the provider explicitly rejected creation
      throw AppError.conflict('A Logestechs package may exist for this order (creation outcome unknown or in progress); reconcile it before cancelling',
        { reason: 'SHIPMENT_NEEDS_RECONCILIATION' });
    }
    if (shipment.cancelStatus === 'PROCESSING') throw AppError.conflict('A Logestechs cancellation is already in progress');
    if (shipment.providerStatus && shipment.providerStatus !== CANCELLABLE_PROVIDER_STATUS) {
      throw AppError.conflict(`Logestechs only cancels packages awaiting dispatcher assignment; this one is ${shipment.providerStatus}. Contact the Logestechs help center`,
        { reason: 'PROVIDER_CANCELLATION_NOT_ALLOWED', providerStatus: shipment.providerStatus });
    }
    const claim = await this.db.shipment.updateMany({ where: { orderId, cancelStatus: shipment.cancelStatus }, data: { cancelStatus: 'PROCESSING', cancelLastError: null } });
    if (!claim.count) throw AppError.conflict('A Logestechs cancellation is already in progress');
    let raw: unknown;
    try {
      raw = await this.client.cancelPackage(pickIdentifier(idsOf(shipment))!);
    } catch (error) {
      await this.db.shipment.updateMany({ where: { orderId, cancelStatus: 'PROCESSING' }, data: {
        cancelStatus: outcomeOf(error) === 'FAILED' ? 'FAILED' : 'UNKNOWN', cancelLastError: errorMessage(error, 'Unexpected Logestechs cancellation failure') } });
      throw error;
    }
    await this.db.shipment.update({ where: { orderId }, data: { cancelStatus: 'SUCCEEDED', cancelledAt: new Date(), cancelResponse: asJson(raw ?? null), cancelLastError: null } });
    await this.syncStatus(orderId).catch(() => undefined); // best effort: show the provider's own cancelled status
    return 'CANCELLED';
  }
}

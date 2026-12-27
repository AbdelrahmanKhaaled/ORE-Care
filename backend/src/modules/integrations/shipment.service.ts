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
import { generateUuidV7 } from '../../common/utils/uuid.js';
import {
  expectedDeliveryDateOf,
  extractExpectedDelivery,
  FINAL_PROVIDER_STATUSES,
  mapLogestechsStatus,
  ShipmentSemanticStatus,
} from './logestechs-status-mapping.js';
import type { OrderLifecycleEvent } from '../orders/orders.notifications.js';

type Db = PrismaClient;
type ShipmentRow = NonNullable<OrderDetail['shipment']>;

/** The only status the cancel description names as cancellable ("pending ... dispatcher assignment"). */
export const CANCELLABLE_PROVIDER_STATUS: ProviderStatusKey = 'APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER';

/** Shipment creation executes real provider packages: it stays off until the create response is verified on the test server. */
export function shipmentCreationEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.LOGESTECHS_SHIPMENT_CREATION_ENABLED?.trim().toLowerCase() === 'true';
}

/** What ShipmentService needs from the order domain (implemented by OrdersService; every method is idempotent and forward-only). */
export interface ProviderDeliveryHandler {
  applyProviderDelivery(orderId: string, event?: { providerEventId?: string | null; occurredAt?: Date }): Promise<unknown>;
  applyProviderHandover?(orderId: string, event: { providerEventId?: string | null; rawStatus: string }): Promise<unknown>;
  recordShipmentEvent?(orderId: string, event: {
    type: 'SHIPMENT_CREATED' | 'SHIPMENT_UPDATE' | 'SHIPMENT_EXCEPTION' | 'SHIPMENT_CREATION_FAILED';
    dedupeKey: string; rawStatus?: string | null; normalized?: string | null; customerVisible: boolean; internalNote?: string | null;
    customerNote?: string | null; providerEventId?: string | null; notify?: OrderLifecycleEvent;
  }): Promise<boolean>;
  recordExpectedDelivery?(orderId: string, expectedDeliveryDate: string): Promise<boolean>;
}

/** Where a status observation comes from (persisted on shipment_events.source). */
export interface StatusSyncContext {
  source: 'WEBHOOK' | 'POLL' | 'MANUAL' | 'LINK' | 'CREATE';
  webhookEventId?: string | null;
}

export interface ShipmentCancelHook {
  cancelForOrder(orderId: string): Promise<'NO_SHIPMENT' | 'ALREADY_CANCELLED' | 'CANCELLED'>;
}

export type StatusSyncResult = { providerStatus: string | null; normalizedStatus?: string | null; recognized: boolean; orderStatusChanged: boolean; changed?: boolean };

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
 * Maps a PREPARING, INBUCO-approved DELIVERY order to the documented POST /packages body from persisted order data only:
 *  - receiver: the stored delivery snapshot (name, phone as stored);
 *  - destinationAddress.addressLine1: street, building, floor, apartment, district (area), landmark and the SPL short address
 *    (the collection documents no dedicated short-address field, so it travels in the address text and is never dropped);
 *  - destinationAddress.city: the stored city NAME ("Missing ids are filled in automatically" per the create description);
 *    cityId / villageId only when an earlier optional quote persisted verified provider ids. Nothing is defaulted or invented;
 *  - shipmentType "COD" (the only documented value) and `cod` = the authoritative outstanding amount: the PENDING cash-on-delivery
 *    payment (items - discounts + shipping + COD fee, as confirmed with INBUCO). A payment that is not PENDING collects 0.
 *  - no quote is required: the description says the provider computes the delivery cost from the account's own rates, and the
 *    carrier cost never changes the customer's stored shipping fee.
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
  const city = delivery.cityName?.trim();
  const config = (order.shipment?.configuration ?? {}) as QuoteConfiguration;
  const cityId = config.destination?.city?.id;
  const villageId = config.destination?.village?.id;
  if (!city && !(Number.isInteger(cityId) && Number.isInteger(villageId))) {
    throw AppError.badRequest('The delivery address has no city to send to Logestechs', { reason: 'MISSING_PROVIDER_ADDRESS' });
  }
  const addressLine1 = [delivery.street, delivery.building, delivery.floor && `Floor ${delivery.floor}`,
    delivery.apartment && `Apartment ${delivery.apartment}`, delivery.areaName, delivery.landmark,
    delivery.shortAddress && `Short address (SPL): ${delivery.shortAddress}`].filter(Boolean).join(', ');
  const pkg = {
    ...(config.parcelType?.id && { parcelTypeId: config.parcelType.id }),
    ...(config.vehicleType?.id && { vehicleTypeId: config.vehicleType.id }),
    ...(config.serviceType?.id && { serviceTypeId: config.serviceType.id }),
  };
  // Outstanding cash to collect: only a still-PENDING cash payment is collected; anything already settled collects nothing.
  const cod = payment.status === 'PENDING' ? Math.round(Number(payment.amount) * 100) / 100 : 0;
  return {
    receiverName: delivery.recipientName,
    receiverPhone: delivery.recipientPhone,
    shipmentType: 'COD',
    cod,
    destinationAddress: {
      addressLine1,
      ...(city && { city }),
      ...(Number.isInteger(cityId) && Number.isInteger(villageId) && { cityId: cityId!, villageId: villageId! }),
    },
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
      // No quote prerequisite (see buildCreatePackageRequest). The shipment row is created on first use and reused afterwards.
      const shipment = order.shipment ?? await tx.shipment.create({
        data: { id: generateUuidV7(), orderId, provider: SHIPPING_PROVIDER, operationStatus: 'PENDING' },
      }) as ShipmentRow;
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
        data: { operationStatus: 'PROCESSING', createAttempts: { increment: 1 }, createRequest: asJson(body), lastError: null, cod: body.cod,
          exceptionReason: null, exceptionAt: null },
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
      // have created a package, so they are UNKNOWN and block automatic retries. NOT_SENT (provider not configured) never
      // reached Logestechs: the attempt is released as PENDING so a later run can create it.
      // Conditional on PROCESSING: a late failure must not overwrite an administrator's reconciliation.
      const outcome = outcomeOf(error);
      const status = outcome === 'NOT_SENT' ? 'PENDING' : outcome === 'FAILED' ? 'FAILED' : 'UNKNOWN';
      const now = new Date();
      await this.db.shipment.updateMany({ where: { orderId, operationStatus: 'PROCESSING' }, data: {
        operationStatus: status, lastError: errorMessage(error, 'Unexpected Logestechs creation failure'),
        ...(status !== 'PENDING' && { exceptionReason: status === 'FAILED' ? 'CREATION_REJECTED' : 'CREATION_OUTCOME_UNKNOWN', exceptionAt: now }) } });
      logger.warn(`Logestechs shipment creation failed for order ${orderId} (actor ${actorId ?? 'system'})`);
      if (status !== 'PENDING') {
        if (this.orders?.recordShipmentEvent) {
          await this.orders.recordShipmentEvent(orderId, { type: 'SHIPMENT_CREATION_FAILED', dedupeKey: `shipment-create-failed:${orderId}:${now.getTime()}`,
            customerVisible: false, internalNote: `${status}: ${errorMessage(error, 'Unexpected Logestechs creation failure')}` }).catch(() => undefined);
        }
      }
      throw error;
    }
    const ids = extractPackageIdentifiers(raw);
    if (!ids) {
      await this.db.shipment.updateMany({ where: { orderId, operationStatus: 'PROCESSING' }, data: {
        operationStatus: 'UNKNOWN', createResponse: asJson(raw),
        lastError: 'Logestechs answered without a package id, barcode or invoice; the package must be linked manually' } });
      throw AppError.serviceUnavailable('Logestechs answered without a package identifier; the shipment was not recorded as created', { outcome: 'UNKNOWN' });
    }
    const expected = extractExpectedDelivery(raw);
    const createdStatus = extractProviderStatus(raw);
    try {
      await this.db.shipment.update({ where: { orderId }, data: {
        operationStatus: 'SUCCEEDED', externalId: ids.id, barcode: ids.barcode, invoice: ids.invoice, createResponse: asJson(raw),
        providerCreatedAt: new Date(), providerStatus: createdStatus, lastError: null, exceptionReason: null, exceptionAt: null,
        normalizedStatus: createdStatus ? mapLogestechsStatus(createdStatus).normalized : ShipmentSemanticStatus.CREATED,
        ...(expected && { expectedDeliveryRaw: expected.raw, expectedDeliveryAt: expected.at, expectedDeliveryKind: expected.kind }) } });
    } catch (error) {
      // e.g. unique violation: the identifier already belongs to another shipment. Keep the provider answer for reconciliation.
      await this.db.shipment.update({ where: { orderId }, data: { operationStatus: 'UNKNOWN', createResponse: asJson(raw),
        lastError: 'Logestechs created a package whose identifiers could not be stored; reconcile it manually' } }).catch(() => undefined);
      throw error;
    }
    logger.info(`Logestechs shipment created for order ${orderId}`);
    await this.afterCreation(orderId, ids, expected);
    return { created: true };
  }

  /** Timeline + expected delivery announcement after a successful creation (best effort: the package is already persisted). */
  private async afterCreation(orderId: string, ids: PackageIdentifiers, expected: ReturnType<typeof extractExpectedDelivery>): Promise<void> {
    try {
      const row = await this.db.shipment.findUnique({ where: { orderId }, select: { id: true } });
      if (row) {
        await this.db.shipmentEvent.create({ data: { id: generateUuidV7(), shipmentId: row.id, orderId, source: 'CREATE',
          rawStatus: null, normalizedStatus: ShipmentSemanticStatus.CREATED } });
      }
      await this.orders?.recordShipmentEvent?.(orderId, { type: 'SHIPMENT_CREATED', dedupeKey: `shipment-created:${orderId}`, customerVisible: false,
        internalNote: `Logestechs package created (${[ids.id && `id ${ids.id}`, ids.barcode && `barcode ${ids.barcode}`].filter(Boolean).join(', ') || 'identifiers recorded'})` });
      const date = expected ? expectedDeliveryDateOf(expected.kind, expected.at) : null;
      if (date) await this.orders?.recordExpectedDelivery?.(orderId, date);
    } catch (error) {
      logger.warn(`Post-creation bookkeeping failed for order ${orderId}: ${errorMessage(error, 'unexpected error')}`);
    }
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
      const linkedStatus = extractProviderStatus(raw) ?? shipment.providerStatus;
      await this.db.shipment.update({ where: { orderId }, data: {
        operationStatus: 'SUCCEEDED', externalId: ids.id, barcode: ids.barcode, invoice: ids.invoice, lastError: null,
        providerStatus: linkedStatus, statusResponse: asJson(raw), statusSyncedAt: new Date(), exceptionReason: null, exceptionAt: null,
        normalizedStatus: linkedStatus ? mapLogestechsStatus(linkedStatus).normalized : ShipmentSemanticStatus.CREATED } });
    } catch {
      throw AppError.conflict('That Logestechs package is already linked to another order', { reason: 'PACKAGE_ALREADY_LINKED' });
    }
  }

  /**
   * GET /packages/status for the persisted identifier (the authoritative status, for webhooks and polling alike). The raw
   * provider status and its normalized meaning are stored separately; a CHANGE is recorded once (compare-and-swap on the stored
   * raw status) as a shipment event and applied to the order through the forward-only order domain:
   *  - HANDOVER  -> handed_over_at (first time) and PREPARING -> OUT_FOR_DELIVERY;
   *  - DELIVERED -> carrier delivered_at (first time) and -> DELIVERED (opens the 24-hour completion window once);
   *  - DELIVERY_POSTPONED -> customer-visible timeline entry + notification;
   *  - EXCEPTION (refused, returned, cancelled at the carrier, closed without delivery, undocumented) -> exception flag + admin-only
   *    timeline entry; the order is never completed or cancelled automatically.
   * An unrecognized answer is stored for administrators; the previous provider status is kept, never replaced by a guess.
   */
  async syncStatus(orderId: string, context: StatusSyncContext = { source: 'MANUAL' }): Promise<StatusSyncResult> {
    const shipment = await this.db.shipment.findUnique({ where: { orderId } });
    if (!shipment || shipment.operationStatus !== 'SUCCEEDED' || !hasIds(shipment)) {
      throw AppError.conflict('The order has no Logestechs shipment to track', { reason: 'NO_SHIPMENT' });
    }
    const raw = await this.client.packageStatus(pickIdentifier(idsOf(shipment))!);
    const status = extractProviderStatus(raw);
    const now = new Date();
    const expected = extractExpectedDelivery(raw);
    await this.db.shipment.update({ where: { orderId }, data: {
      statusResponse: asJson(raw), statusSyncedAt: now,
      ...(expected && { expectedDeliveryRaw: expected.raw, expectedDeliveryAt: expected.at, expectedDeliveryKind: expected.kind }) } });
    const expectedDate = expected ? expectedDeliveryDateOf(expected.kind, expected.at) : null;
    if (expectedDate && this.orders?.recordExpectedDelivery) await this.orders.recordExpectedDelivery(orderId, expectedDate).catch(() => false);
    if (!status) return { providerStatus: shipment.providerStatus, normalizedStatus: shipment.normalizedStatus, recognized: false, orderStatusChanged: false, changed: false };

    const mapping = mapLogestechsStatus(status);
    // Compare-and-swap on the stored raw status: concurrent webhook + poll observations record one change.
    const changed = status !== shipment.providerStatus && (await this.db.shipment.updateMany({
      where: { orderId, providerStatus: shipment.providerStatus },
      data: {
        providerStatus: status, normalizedStatus: mapping.normalized, lastEventAt: now,
        ...(mapping.effect === 'HANDOVER' && !shipment.handedOverAt && { handedOverAt: now }),
        ...(mapping.effect === 'DELIVERED' && { ...(!shipment.handedOverAt && { handedOverAt: now }), ...(!shipment.deliveredAt && { deliveredAt: now }) }),
        ...(mapping.effect === 'EXCEPTION' && { exceptionReason: `CARRIER_${status}`.slice(0, 100), exceptionAt: now }),
      },
    })).count === 1;
    let orderStatusChanged = false;
    if (changed) {
      const eventId = generateUuidV7();
      await this.db.shipmentEvent.create({ data: { id: eventId, shipmentId: shipment.id, orderId, source: context.source, rawStatus: status,
        normalizedStatus: mapping.normalized, webhookEventId: context.webhookEventId ?? null, occurredAt: now } });
      orderStatusChanged = await this.applyOrderEffect(orderId, status, mapping, eventId, now);
    } else if (status === shipment.providerStatus) {
      // Re-observing the stored status (duplicate webhook / poll) heals effects interrupted after the status was saved (crash
      // between the status write and the order effect). Every effect is idempotent and keyed by the SAME carrier event, so the
      // recovery never double-transitions, double-notifies or restarts the 24-hour window.
      const previous = await this.db.shipmentEvent.findFirst({ where: { shipmentId: shipment.id, rawStatus: status }, orderBy: { createdAt: 'desc' } });
      const eventId = previous?.id ?? generateUuidV7();
      if (!previous) {
        await this.db.shipmentEvent.create({ data: { id: eventId, shipmentId: shipment.id, orderId, source: context.source, rawStatus: status,
          normalizedStatus: mapping.normalized, webhookEventId: context.webhookEventId ?? null, occurredAt: shipment.lastEventAt ?? now } });
      }
      const at = mapping.effect === 'DELIVERED' ? (shipment.deliveredAt ?? previous?.occurredAt ?? now) : (previous?.occurredAt ?? now);
      orderStatusChanged = await this.applyOrderEffect(orderId, status, mapping, eventId, at);
    }
    return { providerStatus: status, normalizedStatus: mapping.normalized, recognized: mapping.normalized !== ShipmentSemanticStatus.UNKNOWN, orderStatusChanged, changed };
  }

  private async applyOrderEffect(orderId: string, status: string, mapping: ReturnType<typeof mapLogestechsStatus>, eventId: string, at: Date): Promise<boolean> {
    if (!this.orders) return false;
    const order = await this.db.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (!order) return false;
    switch (mapping.effect) {
      case 'DELIVERED':
        if (order.status !== 'OUT_FOR_DELIVERY' && order.status !== 'PREPARING') return false;
        await this.orders.applyProviderDelivery(orderId, { providerEventId: `logestechs:${eventId}`, occurredAt: at });
        return true;
      case 'HANDOVER':
        // Healing included: applyProviderHandover is a forward-only no-op unless the order is still PREPARING.
        if (order.status !== 'PREPARING' || !this.orders.applyProviderHandover) return false;
        await this.orders.applyProviderHandover(orderId, { providerEventId: `logestechs:${eventId}`, rawStatus: status });
        return true;
      case 'DELIVERY_POSTPONED':
        await this.orders.recordShipmentEvent?.(orderId, { type: 'SHIPMENT_UPDATE', dedupeKey: `shipment-event:${eventId}`, rawStatus: status,
          normalized: mapping.normalized, customerVisible: true, customerNote: null, providerEventId: `logestechs:${eventId}`,
          notify: { kind: 'DELIVERY_POSTPONED', eventId } });
        return false;
      case 'EXCEPTION':
        await this.orders.recordShipmentEvent?.(orderId, { type: 'SHIPMENT_EXCEPTION', dedupeKey: `shipment-event:${eventId}`, rawStatus: status,
          normalized: mapping.normalized, customerVisible: false, providerEventId: `logestechs:${eventId}`,
          internalNote: `Carrier exception ${status}: ${mapping.description}` });
        return false;
      default:
        // COMPLETED / closed at the carrier while the order was never delivered is an exception, never a delivery.
        if (mapping.normalized === ShipmentSemanticStatus.CLOSED && order.status !== 'DELIVERED' && order.status !== 'CANCELLED') {
          await this.db.shipment.update({ where: { orderId }, data: { exceptionReason: 'CARRIER_CLOSED_WITHOUT_DELIVERY', exceptionAt: at } });
          await this.orders.recordShipmentEvent?.(orderId, { type: 'SHIPMENT_EXCEPTION', dedupeKey: `shipment-event:${eventId}`, rawStatus: status,
            normalized: mapping.normalized, customerVisible: false, internalNote: 'Carrier closed the package but no delivery was observed' });
        }
        return false;
    }
  }

  /** Polls active shipments (missed-webhook fallback). A failing shipment never stops the others. */
  async syncActive(limit = 50): Promise<{ checked: number; failed: number }> {
    const rows = await this.db.shipment.findMany({ where: { provider: SHIPPING_PROVIDER, operationStatus: 'SUCCEEDED', cancelStatus: null }, take: limit });
    let checked = 0; let failed = 0;
    for (const row of rows) {
      if (!hasIds(row) || (row.providerStatus && FINAL_PROVIDER_STATUSES.includes(row.providerStatus))) continue;
      const order = await this.db.order.findUnique({ where: { id: row.orderId }, select: { status: true } });
      if (!order || !['PREPARING', 'OUT_FOR_DELIVERY'].includes(order.status)) continue;
      checked += 1;
      await this.syncStatus(row.orderId, { source: 'POLL' }).catch((error: unknown) => { failed += 1; logger.warn(`Logestechs status sync failed for order ${row.orderId}: ${errorMessage(error, 'unexpected error')}`); });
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
    await this.syncStatus(orderId, { source: 'MANUAL' }).catch(() => undefined); // best effort: show the provider's own cancelled status
    return 'CANCELLED';
  }
}

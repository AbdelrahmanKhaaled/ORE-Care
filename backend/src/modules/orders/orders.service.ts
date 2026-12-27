import { randomBytes } from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { hashRequestPayload, idempotencyKeyConflict, IdempotencyScope } from '../../common/utils/idempotency.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  FulfillmentType,
  InventoryMovementType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import type { OrderIntegration } from '../integrations/order-integration.service.js';
import type { ShipmentCancelHook } from '../integrations/shipment.service.js';
import type { CartLineOutcome, CartLineRequest, CartResponse } from '../cart/cart.types.js';
import type { CouponsService } from '../coupons/coupons.service.js';
import type { CheckoutCouponQuote } from '../coupons/coupons.types.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import type { ShippingPricer, ShippingQuote } from '../settings/shipping-pricing.js';
import {
  CANCELLABLE_ORDER_STATUSES,
  type CancelReasonCode,
  CancelReasonCode as CancelReasons,
  isCancellableStatus,
  notCancellableReason,
} from './orders.cancellation.js';
import { normalizeCustomerNote } from '../../common/utils/customer-note.js';
import { buildOrderStatusNotification } from './orders.notifications.js';
import type { OrderEventBus } from './order-events.js';
import { JobType, type JobQueue, type JobRecord } from '../jobs/job-queue.js';
import { expectedDeliveryDateOf } from '../integrations/logestechs-status-mapping.js';
import { buildOrderLifecycleNotification, type OrderLifecycleEvent } from './orders.notifications.js';
import {
  ActorType,
  autoCompleteWindowMs,
  buildCustomerTimeline,
  buildOperationalTimeline,
  CompletionSource,
  EventSource,
  legacyStatusHistory,
  ORDER_STATUS_LABELS,
  OrderEventType,
  type OperationalTimelineEntry,
} from './order-timeline.js';
import { RefundRequestStatus } from '../../generated/prisma/enums.js';
import { isQuoteUsable, quoteExpiresAt } from '../integrations/shipping-quote.service.js';
import type {
  CheckoutAddress,
  CheckoutCartItem,
  OrderDetail,
  OrdersRepository,
  OrderSummary,
} from './orders.repository.js';
import type {
  CreateOrderInput,
  CreateOrderReviewInput,
  OrderDetailResponse,
  OrderPreviewResponse,
  OrderSummaryResponse,
  PaginatedOrdersResponse,
  ReorderItemResult,
  ReorderItemStatus,
  ReorderResponse,
  UpdateOrderStatusInput,
} from './orders.types.js';
import type { AdminOrderListQueryInput, OrderListQueryInput } from './orders.validation.js';

export const ORDER_CURRENCY = STORE_CURRENCY;

/**
 * Admin status transitions after confirmation (delivery fulfillment only).
 * PENDING -> CONFIRMED goes through the dedicated confirm flow (inventory deduction),
 * PENDING -> CANCELLED through customer cancellation.
 */
const ADMIN_STATUS_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus>> = {
  [OrderStatus.CONFIRMED]: OrderStatus.PREPARING,
  [OrderStatus.PREPARING]: OrderStatus.OUT_FOR_DELIVERY,
  [OrderStatus.OUT_FOR_DELIVERY]: OrderStatus.DELIVERED,
};

/** States an INBUCO order.cancelled may move to CANCELLED (the goods have not left the store). */
const ERP_CANCELLABLE_STATUSES: OrderStatus[] = CANCELLABLE_ORDER_STATUSES;

/** Identifies an order in an INBUCO notification: `orderId` = order.created `order.id`, `orderNumber` = `order.number`. */
export interface ErpOrderNotification {
  orderId: string;
  orderNumber?: string | null;
}

export interface ErpOrderEventOutcome {
  /** APPLIED = state changed; ALREADY_APPLIED = duplicate; RECORDED = data stored without a transition; IGNORED = not applicable. */
  outcome: 'APPLIED' | 'ALREADY_APPLIED' | 'RECORDED' | 'IGNORED';
  status: OrderStatus;
  orderNumber: string;
  reason?: string;
  /** Units of local reservation released by this notification. */
  released?: number;
  fulfillmentType?: FulfillmentType;
}

/** The customer-facing note of a status change: trimmed, whitespace-collapsed, null when blank. */
function cleanNote(note: string | null | undefined): string | null {
  return normalizeCustomerNote(note);
}

/** 409 ERP_ORDER_APPROVAL_REQUIRED: CONFIRMED -> PREPARING before INBUCO sent order.confirmed. */
export const ERP_ORDER_APPROVAL_REQUIRED = 'ERP_ORDER_APPROVAL_REQUIRED';
function erpApprovalRequired(currentStatus: OrderStatus): AppError {
  return AppError.conflict(
    'This order has not been approved by INBUCO ERP yet. It can be moved to PREPARING after the ERP approval is received.',
    { reason: ERP_ORDER_APPROVAL_REQUIRED, code: ERP_ORDER_APPROVAL_REQUIRED, currentStatus, requestedStatus: OrderStatus.PREPARING },
  );
}

type PickupRow = NonNullable<OrderDetail['pickup']>;
/**
 * Pickup block of an order. `branchAddress` keeps its historical meaning (the snapshot taken when the branch was assigned) and
 * falls back to the live branch address when the snapshot is empty; '' means the branch has no address (nothing is invented).
 * `branch` is the live INBUCO-synced branch record with null for every missing part.
 */
function toPickupResponse(pickup: PickupRow): NonNullable<OrderDetailResponse['pickup']> {
  const live = pickup.branch ?? null;
  const address = [live?.addressLine, live?.district, live?.city].map((part) => part?.trim()).filter(Boolean).join(', ') || null;
  return {
    branchId: pickup.branchId, branchName: pickup.branchName,
    branchAddress: pickup.branchAddress?.trim() || live?.addressLine?.trim() || '',
    branch: { id: pickup.branchId, name: live?.name ?? pickup.branchName, address: live?.addressLine?.trim() || pickup.branchAddress?.trim() || null,
      fullAddress: address ?? (pickup.branchAddress?.trim() || null), district: live?.district ?? null, city: live?.city ?? null, phone: live?.phone ?? null },
    pickupCode: pickup.pickupCode, estimatedReadyAt: pickup.estimatedReadyAt, readyAt: pickup.readyAt, pickedUpAt: pickup.pickedUpAt,
  };
}

/** PENDING = submitted / confirmed but INBUCO has not approved; null before the order is confirmed or when it was cancelled. */
function toErpApproval(order: OrderDetail): OrderDetailResponse['erpApproval'] {
  if (order.status === OrderStatus.PENDING || order.status === OrderStatus.CANCELLED || !order.erpSubmission) return null;
  const approvedAt = order.erpSubmission.erpConfirmedAt;
  const invoice = order.erpSubmission.erpInvoice as { number?: unknown } | null;
  return { status: approvedAt ? 'APPROVED' : 'PENDING', approvedAt: approvedAt ?? null,
    invoiceNumber: approvedAt && typeof invoice?.number === 'string' ? invoice.number : null };
}

const REFUNDABLE_ORDER_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];
const ACTIVE_REFUND_REQUEST_STATUSES: RefundRequestStatus[] = [
  RefundRequestStatus.REQUESTED, RefundRequestStatus.APPROVED, RefundRequestStatus.PROCESSING,
  RefundRequestStatus.REFUNDED, RefundRequestStatus.FAILED, RefundRequestStatus.UNKNOWN,
];
/** Whether a refund request can be started now (the refund module re-checks everything under a row lock). */
function canRequestRefund(order: OrderDetail): boolean {
  if (!REFUNDABLE_ORDER_STATUSES.includes(order.status) || order.payments[0]?.status !== PaymentStatus.PAID) return false;
  if (order.returnRequest && order.returnRequest.status !== 'REJECTED') return false;
  const claimed = new Map<string, number>();
  for (const request of order.refundRequests) {
    if (!ACTIVE_REFUND_REQUEST_STATUSES.includes(request.status)) continue;
    for (const line of request.items) claimed.set(line.orderItemId, (claimed.get(line.orderItemId) ?? 0) + line.quantity);
  }
  return order.items.some((item) => item.quantity - (claimed.get(item.id) ?? 0) > 0);
}

const sumOf = (values: Map<string, number>) => [...values.values()].reduce((sum, value) => sum + value, 0);

/** Orders still moving through fulfillment (`scope=current`). */
export const CURRENT_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.OUT_FOR_DELIVERY,
];

/** Finished orders (`scope=past`). */
export const PAST_ORDER_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP, OrderStatus.CANCELLED];

/** Orders the customer received and may therefore rate. */
const REVIEWABLE_ORDER_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];

interface CancelHistory {
  note: string | null;
  internalNote: string | null;
  source?: EventSource;
  actorType?: ActorType;
}

/** One order history row (id, event type and visibility are filled in). */
type HistoryInput = Omit<Prisma.OrderStatusHistoryUncheckedCreateInput, 'id'> & { id?: string };

/** Where a status change comes from; drives history attribution and the few source-specific rules. */
export interface TransitionContext {
  source?: EventSource;
  actorType?: ActorType;
  providerEventId?: string | null;
  /** Provider time of the event (e.g. carrier delivery time); defaults to now. */
  occurredAt?: Date;
  /** Carrier-driven transitions skip the admin dispatch gate (the carrier itself reported the possession). */
  fromCarrier?: boolean;
  /** Customer confirmation of receipt (completes the order in the same transaction). */
  customerConfirmation?: boolean;
  metadata?: Prisma.InputJsonValue;
}

interface CancelArgs {
  orderId: string;
  ownerId?: string;
  customerNote?: string | null;
  reasonCode: CancelReasonCode | null;
  reason: string;
  idempotency?: { key: string; requestHash: string };
}

export interface OrderActor {
  id: string;
  role: string;
}

type UnavailableReason = 'UNAVAILABLE' | 'INSUFFICIENT_STOCK';

interface UnavailableCartItem {
  cartItemId: string;
  sku: string;
  reason: UnavailableReason;
  available?: number;
  requested?: number;
}

/** Saves the per-product reviews of an order rating (implemented by the reviews module). */
export interface OrderReviewWriter {
  replaceOrderItemReviews(
    userId: string,
    reviews: ReadonlyArray<{ orderItemId: string; productId: string; rating: number; comment: string | null }>,
    tx: Prisma.TransactionClient,
  ): Promise<void>;
}

/** Fills the customer's cart for a reorder (implemented by the cart module). */
export interface ReorderCart {
  addLines(
    userId: string,
    lines: ReadonlyArray<CartLineRequest>,
  ): Promise<{ cart: CartResponse; outcomes: Map<string, CartLineOutcome> }>;
}

export class OrdersService {
  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly inventoryService: InventoryService,
    private readonly loyaltyService: LoyaltyService,
    private readonly couponsService: CouponsService,
    private readonly notifications?: NotificationPublisher,
    private readonly reviews?: OrderReviewWriter,
    private readonly cart?: ReorderCart,
    private readonly integration?: OrderIntegration,
    private readonly shipments?: ShipmentCancelHook,
    /** Prices shipping from the admin-editable shipping settings (required to preview or place an order). */
    private readonly shipping?: ShippingPricer,
    /** Receives `order.preparing` after an administrator moves an order to PREPARING (the Shipment Gateway hand-off). */
    private readonly events?: OrderEventBus,
    /** Durable outbox / scheduler: notification recovery, automatic PREPARING, shipment creation, 24-hour completion. */
    private readonly jobs?: JobQueue,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  /**
   * Creates a PENDING cash-on-delivery order from the user's cart.
   * Stock is validated and RESERVED (SALE movements) in the same transaction; the reservation is released
   * when the order is cancelled. ERP stock values never restore a reservation.
   * Requested loyalty points and the cart's coupon are redeemed in the same transaction, so a failed
   * order never consumes either.
   */
  async createOrder(userId: string, input: CreateOrderInput): Promise<OrderDetailResponse> {
    return (await this.placeOrder(userId, input)).order;
  }

  /**
   * `createOrder` with optional replay protection. With an Idempotency-Key (already validated and normalized by the
   * caller) the key's record is inserted as the FIRST statement of the order transaction, so it exists if and only if the
   * order committed:
   *  - the same key and payload again returns the committed order (`replayed: true`) without touching stock, coupon,
   *    loyalty, ERP, shipment or notifications;
   *  - the same key with another payload is a 409 IDEMPOTENCY_KEY_CONFLICT;
   *  - a concurrent request with the same key waits on the unique index (user, scope, key) and then either replays the
   *    winner's order or, if the winner rolled back, proceeds;
   *  - a failed or rolled-back attempt leaves no record, so the client may retry with the same key.
   * The key is scoped to the authenticated customer and to the server-defined `orders.create` scope.
   */
  async placeOrder(userId: string, input: CreateOrderInput, idempotencyKey?: string): Promise<{ order: OrderDetailResponse; replayed: boolean }> {
    const idempotency = idempotencyKey ? { key: idempotencyKey, requestHash: hashOrderRequest(input) } : undefined;
    if (idempotency) {
      const replay = await this.replayIfRecorded(userId, idempotency);
      if (replay) return { order: replay, replayed: true };
    }

    const orderId = generateUuidV7();
    const orderNumber = generateOrderNumber();
    let prepared: Awaited<ReturnType<OrdersService['prepareCheckout']>>;
    try {
      prepared = await this.prepareCheckout(userId, input, orderId);
    } catch (error) {
      // A concurrent request with the same key may have committed (and emptied the cart) in the meantime.
      const replay = idempotency ? await this.replayIfRecorded(userId, idempotency) : null;
      if (replay) return { order: replay, replayed: true };
      throw error;
    }
    const {
      fulfillmentType,
      cart,
      address,
      lines,
      subtotalCents,
      baseDeliveryFeeCents,
      deliveryFeeCents,
      discountCents,
      coupon,
      loyalty,
      totalCents,
    } = prepared;

    const contact = await this.ordersRepository.getUserContact(userId);
    if (!contact) {
      throw AppError.unauthorized('User not found');
    }

    try {
      await this.ordersRepository.runInTransaction(async (tx) => {
        // First statement: claims (user, scope, key). A duplicate fails here, before anything else is touched, and the
        // record is rolled back together with the order if any later step fails.
        if (idempotency) {
          await this.ordersRepository.createIdempotencyRecord(
            { id: generateUuidV7(), userId, scope: IdempotencyScope.ORDERS_CREATE, key: idempotency.key,
              requestHash: idempotency.requestHash, resourceId: orderId },
            tx,
          );
        }
        // Claiming the cart lines first makes a concurrent duplicate submission fail instead of
        // creating a second order from the same cart.
        const claimed = await this.ordersRepository.deleteCartItems(
          cart.id,
          cart.items.map((item) => item.id),
          tx,
        );
        if (claimed !== cart.items.length) {
          throw AppError.conflict('Your cart changed while the order was being placed. Please review your cart.', {
            reason: 'CART_CHANGED',
          });
        }

        await this.ordersRepository.createOrder(
          {
            id: orderId,
            orderNumber,
            userId,
            status: OrderStatus.PENDING,
            fulfillmentType,
            currency: ORDER_CURRENCY,
            subtotalAmount: fromCents(subtotalCents),
            discountAmount: fromCents(discountCents),
            deliveryFee: fromCents(deliveryFeeCents),
            couponId: coupon?.couponId ?? null,
            couponCode: coupon?.code ?? null,
            loyaltyPointsRedeemed: loyalty.pointsApplied,
            loyaltyDiscountAmount: fromCents(loyalty.discountCents),
            totalAmount: fromCents(totalCents),
            customerName: contact.fullName,
            customerPhone: contact.phoneE164,
            notes: input.notes ?? null,
          },
          tx,
        );

        if (coupon) {
          await this.couponsService.redeemForOrder(
            {
              quote: coupon,
              cartId: cart.id,
              userId,
              orderId,
              subtotalCents,
              deliveryFeeCents: baseDeliveryFeeCents,
            },
            tx,
          );
        }

        await this.loyaltyService.redeemForOrder(
          { userId, orderId, orderNumber, points: loyalty.pointsApplied },
          tx,
        );

        await this.ordersRepository.createOrderItems(
          lines.map(({ lineTotalCents: _lineTotalCents, ...data }) => data),
          tx,
        );

        for (const line of lines) {
          await this.reserveStockForLine(orderNumber, orderId, userId, line, tx);
        }

        if (address) await this.ordersRepository.createOrderDelivery(
          {
            orderId,
            addressId: address.id,
            recipientName: address.recipientName,
            recipientPhone: address.recipientPhone,
            cityName: address.area.city.name,
            areaName: address.area.name,
            street: address.street,
            building: address.building,
            floor: address.floor,
            apartment: address.apartment,
            landmark: address.landmark,
            shortAddress: address.shortAddress,
            latitude: address.latitude,
            longitude: address.longitude,
          },
          tx,
        );

        await this.ordersRepository.createPaymentRecord(
          {
            id: generateUuidV7(),
            orderId,
            method: PaymentMethod.CASH_ON_DELIVERY,
            status: PaymentStatus.PENDING,
            amount: fromCents(totalCents),
            currency: ORDER_CURRENCY,
          },
          tx,
        );

        await this.recordHistory(
          { orderId, fromStatus: null, toStatus: OrderStatus.PENDING, changedBy: userId, source: EventSource.CUSTOMER, actorType: ActorType.CUSTOMER },
          tx,
        );
      });
    } catch (error) {
      // Lost the race on the unique key: the winner's order is the answer. Any other failure (including a unique
      // violation unrelated to the key) is rethrown; the transaction rolled back, so no record remains.
      const replay = idempotency && isUniqueConstraintError(error) ? await this.replayIfRecorded(userId, idempotency) : null;
      if (replay) return { order: replay, replayed: true };
      throw error;
    }

    // Notifications run only for the request that created the order, never for a replay.
    return { order: await this.respondAndNotify(orderId, OrderStatus.PENDING, null, 'customer'), replayed: false };
  }

  /** The order a committed record points to; 409 when the key was used with a different payload; null when unused. */
  private async replayIfRecorded(userId: string, idempotency: { key: string; requestHash: string }): Promise<OrderDetailResponse | null> {
    const record = await this.ordersRepository.findIdempotencyRecord(userId, IdempotencyScope.ORDERS_CREATE, idempotency.key);
    if (!record) return null;
    if (record.requestHash !== idempotency.requestHash) throw idempotencyKeyConflict();
    const order = await this.ordersRepository.getOrderById(record.resourceId);
    if (!order || order.userId !== userId) throw AppError.internal('Order could not be loaded');
    return this.toOrderDetailResponse(order, 'customer');
  }

  /**
   * Prices the current cart for delivery to the given address exactly as `createOrder` would,
   * applying the same cart and address checks, without creating anything.
   */
  async previewOrder(userId: string, input: CreateOrderInput): Promise<OrderPreviewResponse> {
    const { fulfillmentType, cart, address, lines, subtotalCents, deliveryFeeCents, discountCents, coupon, loyalty, totalCents, shipping } =
      await this.prepareCheckout(userId, input, generateUuidV7());
    const { discountCents: loyaltyDiscountCents, ...loyaltyQuote } = loyalty;

    return {
      currency: ORDER_CURRENCY,
      fulfillmentType,
      paymentMethods: [PaymentMethod.CASH_ON_DELIVERY],
      itemCount: cart.items.reduce((sum, item) => sum + item.quantity, 0),
      subtotalAmount: subtotalCents / 100,
      discountAmount: discountCents / 100,
      deliveryFee: deliveryFeeCents / 100,
      shipping: {
        fee: shipping.feeCents / 100,
        chargedFee: deliveryFeeCents / 100,
        freeShippingThreshold: shipping.freeShippingThresholdCents / 100,
        qualifyingAmount: subtotalCents / 100,
        remainingForFreeShipping: shipping.remainingForFreeShippingCents / 100,
        freeShippingApplied: shipping.rule === 'FREE_SHIPPING_THRESHOLD_REACHED',
        rule: shipping.rule,
      },
      coupon: coupon
        ? {
            code: coupon.code,
            discountType: coupon.discountType,
            discountAmount: coupon.discountCents / 100,
            deliveryDiscountAmount: coupon.deliveryDiscountCents / 100,
          }
        : null,
      loyaltyDiscountAmount: loyaltyDiscountCents / 100,
      totalAmount: totalCents / 100,
      loyalty: loyaltyQuote,
      deliveryAddress: address ? {
        recipientName: address.recipientName,
        recipientPhone: address.recipientPhone,
        cityName: address.area.city.name,
        areaName: address.area.name,
        street: address.street,
        building: address.building,
        floor: address.floor,
        apartment: address.apartment,
        landmark: address.landmark,
        shortAddress: address.shortAddress,
      } : null,
      items: lines.map((line) => ({
        productId: line.productId ?? null,
        productName: line.productName,
        brandName: line.brandName,
        sku: line.sku,
        sizeLabel: line.sizeLabel ?? null,
        imageUrl: line.imageUrl ?? null,
        unitPrice: Number(line.unitPrice),
        quantity: line.quantity,
        lineTotal: line.lineTotalCents / 100,
      })),
    };
  }

  async getMyOrders(userId: string, query: OrderListQueryInput): Promise<PaginatedOrdersResponse> {
    const { items, total } = await this.ordersRepository.getOrdersByUserId(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      ...(query.scope !== undefined && {
        statuses: query.scope === 'current' ? CURRENT_ORDER_STATUSES : PAST_ORDER_STATUSES,
      }),
    });
    return this.toPaginatedResponse(items, total, query);
  }

  /**
   * Customers can only read their own orders; admins can read any order.
   * Foreign orders are reported as not found so their existence is not revealed.
   */
  async getOrderDetails(actor: OrderActor, orderId: string): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);

    if (!order || (!isAdmin(actor) && order.userId !== actor.id)) {
      throw AppError.notFound('Order not found');
    }

    return this.toOrderDetailResponse(order, isAdmin(actor) ? 'admin' : 'customer');
  }

  /**
   * Customer cancellation (policy 5.1): the customer's own PENDING, CONFIRMED or PREPARING order, i.e. before it has left
   * the store. Everything the order reserved or consumed is given back in the same transaction (see `cancelWithSideEffects`).
   * With an Idempotency-Key (validated and normalized by the caller) a retry of a cancellation that committed returns the
   * cancelled order (`replayed: true`) and runs no side effect again; the same key with another payload is a 409.
   */
  async cancelOrder(
    userId: string,
    orderId: string,
    input: { reasonCode?: CancelReasonCode; reason?: string } = {},
    idempotencyKey?: string,
  ): Promise<{ order: OrderDetailResponse; replayed: boolean }> {
    const reasonCode = input.reasonCode ?? CancelReasons.CUSTOMER_REQUEST;
    const idempotency = idempotencyKey
      ? { key: idempotencyKey, requestHash: hashRequestPayload({ orderId, reasonCode, reason: input.reason ?? null }) }
      : undefined;
    return this.cancelFlow({
      orderId, actorId: userId, ownerId: userId, reasonCode,
      reason: input.reason ?? 'Cancelled by customer', idempotency,
    });
  }

  /**
   * Customer receipt confirmation (POST /orders/:id/received), idempotent:
   *  - OUT_FOR_DELIVERY delivery order: the customer declares receipt -> DELIVERED and completed at once (the existing flow). No
   *    carrier delivery event is fabricated: the shipment's own status and delivery time are left untouched.
   *  - DELIVERED, inside the 24-hour window: completes the order now (the automatic completion job becomes moot).
   *  - already completed: returns the order unchanged (200).
   */
  async confirmReceipt(userId: string, orderId: string): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    if (order.fulfillmentType !== FulfillmentType.DELIVERY) {
      throw AppError.conflict('Pickup orders are completed when the branch records the collection', { reason: 'RECEIPT_NOT_APPLICABLE' });
    }
    if (order.status === OrderStatus.OUT_FOR_DELIVERY) {
      // A customer confirms receipt; they are not recorded as the cash collector.
      const updated = await this.updateOrderStatus(userId, orderId, { status: OrderStatus.DELIVERED, internalNote: 'Customer confirmed receipt' }, null,
        { source: EventSource.CUSTOMER, actorType: ActorType.CUSTOMER, customerConfirmation: true });
      return this.toOrderDetailResponse(await this.getOrderOrFail(updated.id), 'customer');
    }
    if (order.status === OrderStatus.DELIVERED) {
      if (!order.finalizedAt) await this.completeOrder(orderId, CompletionSource.CUSTOMER_CONFIRMATION, new Date(), userId);
      return this.toOrderDetailResponse(await this.getOrderOrFail(orderId), 'customer');
    }
    throw AppError.conflict('Only delivery orders that are out for delivery or delivered can be confirmed as received', {
      reason: 'RECEIPT_NOT_ALLOWED', currentStatus: order.status,
    });
  }

  /**
   * Completes a DELIVERED delivery order exactly once (conditional update on finalized_at IS NULL + a deduplicated history row and
   * notification). Sources: the customer's confirmation, or the automatic completion 24 hours after the verified delivery.
   * Returns false when another writer completed it first or the order is no longer eligible.
   */
  async completeOrder(orderId: string, source: CompletionSource, now: Date, actorId: string | null = null): Promise<boolean> {
    return (await this.completeOrderDecision(orderId, source, now, actorId)) === 'COMPLETED';
  }

  /**
   * The single serialized completion decision. Under the order row lock (taken by every competing writer: receipt confirmation,
   * after-sales requests, cancellations, other workers) and the shipment row lock, an AUTOMATIC completion re-checks delivery type,
   * verified-delivery due time, open disputes and carrier exceptions, so nothing committed concurrently can be missed.
   */
  private async completeOrderDecision(orderId: string, source: CompletionSource, now: Date, actorId: string | null):
    Promise<'COMPLETED' | 'NOT_ELIGIBLE' | 'ALREADY_COMPLETED' | 'BLOCKED' | 'NOT_DUE'> {
    const decision = await this.ordersRepository.runInTransaction(async (tx) => {
      await this.ordersRepository.lockOrder(orderId, tx);
      await this.ordersRepository.lockShipment(orderId, tx);
      const order = await this.ordersRepository.getOrderById(orderId, tx);
      if (!order || order.status !== OrderStatus.DELIVERED) return 'NOT_ELIGIBLE' as const;
      if (order.finalizedAt) return 'ALREADY_COMPLETED' as const;
      if (source === CompletionSource.AUTO_TIMEOUT) {
        if (order.fulfillmentType !== FulfillmentType.DELIVERY || !order.autoCompleteDueAt) return 'NOT_ELIGIBLE' as const;
        if (order.autoCompleteDueAt.getTime() > now.getTime()) return 'NOT_DUE' as const;
        const disputes = await this.ordersRepository.countOpenAfterSales(orderId, tx);
        if (disputes > 0 || order.shipment?.exceptionReason) return 'BLOCKED' as const;
      }
      const affected = await this.ordersRepository.updateOrderWhere({ id: orderId, status: OrderStatus.DELIVERED, finalizedAt: null }, {
        finalizedAt: now, completionSource: source,
        ...(source === CompletionSource.CUSTOMER_CONFIRMATION && { receiptConfirmedAt: now }),
      }, tx);
      if (affected !== 1) return 'ALREADY_COMPLETED' as const;
      await this.recordHistory({
        orderId, fromStatus: OrderStatus.DELIVERED, toStatus: OrderStatus.DELIVERED, eventType: OrderEventType.ORDER_COMPLETED,
        changedBy: actorId, dedupeKey: `order-completed:${orderId}`,
        source: source === CompletionSource.CUSTOMER_CONFIRMATION ? EventSource.CUSTOMER : EventSource.SCHEDULER,
        actorType: source === CompletionSource.CUSTOMER_CONFIRMATION ? ActorType.CUSTOMER : ActorType.SYSTEM,
        internalNote: source === CompletionSource.CUSTOMER_CONFIRMATION ? 'Customer confirmed receipt' : 'Completed automatically 24 hours after the verified delivery',
        metadata: { completionSource: source },
      }, tx, { kind: 'COMPLETED' });
      if (source === CompletionSource.CUSTOMER_CONFIRMATION) await this.jobs?.cancel(`order-complete:${orderId}`, 'Customer confirmed receipt', tx);
      return 'COMPLETED' as const;
    });
    if (decision === 'COMPLETED') {
      const order = await this.getOrderOrFail(orderId);
      await this.notifyLifecycle(order, { kind: 'COMPLETED' });
    }
    return decision;
  }

  /**
   * ORDER_AUTO_COMPLETE job: re-checks everything at run time. Not yet due -> rescheduled to the due time; disputed (an open
   * after-sales request or a carrier exception) -> checked again in 24 hours without completing; otherwise completed once.
   */
  async runAutoCompletion(orderId: string, now: Date): Promise<{ outcome: 'COMPLETED' | 'NOT_ELIGIBLE' | 'ALREADY_COMPLETED' | 'BLOCKED' | 'NOT_DUE'; dueAt?: Date | null }> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.status !== OrderStatus.DELIVERED || order.fulfillmentType !== FulfillmentType.DELIVERY) return { outcome: 'NOT_ELIGIBLE' };
    if (order.finalizedAt) return { outcome: 'ALREADY_COMPLETED' };
    if (!order.autoCompleteDueAt) return { outcome: 'NOT_ELIGIBLE' };
    if (order.autoCompleteDueAt.getTime() > now.getTime()) return { outcome: 'NOT_DUE', dueAt: order.autoCompleteDueAt };
    const disputes = await this.ordersRepository.countOpenAfterSales(orderId);
    const blocked = disputes > 0 || !!order.shipment?.exceptionReason
      // The pre-check is only a fast path: the authoritative decision is re-taken under the locks.
      || (await this.completeOrderDecision(orderId, CompletionSource.AUTO_TIMEOUT, now, null)) === 'BLOCKED';
    if (!blocked) {
      const latest = await this.ordersRepository.getOrderById(orderId);
      return { outcome: latest?.finalizedAt ? (latest.completionSource === CompletionSource.AUTO_TIMEOUT ? 'COMPLETED' : 'ALREADY_COMPLETED') : 'NOT_ELIGIBLE' };
    }
    await this.ordersRepository.runInTransaction((tx) => this.recordHistory({
      orderId, fromStatus: order.status, toStatus: order.status, eventType: OrderEventType.COMPLETION_BLOCKED, customerVisible: false,
      source: EventSource.SCHEDULER, actorType: ActorType.SYSTEM, dedupeKey: `completion-blocked:${orderId}:${now.toISOString().slice(0, 10)}`,
      internalNote: disputes > 0 ? `Automatic completion suspended: ${disputes} open after-sales request(s)` : 'Automatic completion suspended: open dispute or shipment exception',
    }, tx));
    return { outcome: 'BLOCKED' };
  }

  /**
   * Rates the user's own received order, once per order. Each product gets its own rating and
   * comment, saved as a verified review that replaces the customer's earlier review of that product.
   */
  async createOrderReview(userId: string, orderId: string, input: CreateOrderReviewInput): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) {
      throw AppError.notFound('Order not found');
    }
    if (order.orderReview) {
      throw AppError.conflict('You have already rated this order');
    }
    if (!REVIEWABLE_ORDER_STATUSES.includes(order.status)) {
      throw AppError.conflict(`Only delivered orders can be rated (current status: ${order.status})`);
    }

    // One order line per product; a product bought in two sizes is rated once.
    const orderItemByProduct = new Map<string, string>();
    for (const item of order.items) {
      if (item.productId && !orderItemByProduct.has(item.productId)) orderItemByProduct.set(item.productId, item.id);
    }

    const ratings = input.items ?? [...orderItemByProduct.keys()].map((productId) => ({
      productId,
      rating: input.rating ?? 0,
      comment: input.comment,
    }));
    if (input.items) assertEveryProductRated(input.items, orderItemByProduct);

    const orderRating =
      input.rating ?? Math.round(ratings.reduce((sum, entry) => sum + entry.rating, 0) / Math.max(1, ratings.length));

    try {
      await this.ordersRepository.runInTransaction(async (tx) => {
        await this.ordersRepository.createOrderReview(
          {
            id: generateUuidV7(),
            orderId,
            userId,
            rating: orderRating,
            comment: input.items ? null : (input.comment ?? null),
          },
          tx,
        );
        await this.reviews?.replaceOrderItemReviews(
          userId,
          ratings.map((entry) => ({
            orderItemId: orderItemByProduct.get(entry.productId) ?? '',
            productId: entry.productId,
            rating: entry.rating,
            comment: entry.comment ?? null,
          })),
          tx,
        );
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('You have already rated this order');
      }
      throw error;
    }

    return this.toOrderDetailResponse(await this.getOrderOrFail(orderId), 'customer');
  }

  /**
   * Puts the products of one of the user's orders back in their cart, so it can be checked out
   * again. Lines are charged at today's prices (the cart never keeps old prices); products no
   * longer sold are skipped and quantities are capped by stock. Fails only if nothing could be added.
   */
  async reorder(userId: string, orderId: string): Promise<ReorderResponse<CartResponse>> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) {
      throw AppError.notFound('Order not found');
    }
    if (!this.cart) {
      throw AppError.serviceUnavailable('Reordering is not available right now');
    }

    const lines = order.items.flatMap((item) => (item.productId ? [{ productId: item.productId, quantity: item.quantity }] : []));
    const { cart, outcomes } = await this.cart.addLines(userId, lines);

    // Several order lines of one product share its outcome, filled in order.
    const remaining = new Map([...outcomes].map(([productId, outcome]) => [productId, outcome.added]));
    const items: ReorderItemResult[] = order.items.map((item) => {
      const outcome = item.productId ? outcomes.get(item.productId) : undefined;
      const left = item.productId ? (remaining.get(item.productId) ?? 0) : 0;
      const addedQuantity = Math.min(left, item.quantity);
      if (item.productId) remaining.set(item.productId, left - addedQuantity);

      const cartLine = item.productId ? cart.items.find((line) => line.productId === item.productId) : undefined;
      const status: ReorderItemStatus =
        !outcome || outcome.reason === 'UNAVAILABLE'
          ? 'UNAVAILABLE'
          : addedQuantity === 0
            ? 'OUT_OF_STOCK'
            : addedQuantity < item.quantity
              ? 'PARTIAL'
              : 'ADDED';

      return {
        orderItemId: item.id,
        productName: item.productName,
        sizeLabel: item.sizeLabel,
        status,
        requestedQuantity: item.quantity,
        addedQuantity,
        previousUnitPrice: Number(item.unitPrice),
        currentUnitPrice: status === 'UNAVAILABLE' ? null : (cartLine?.unitPrice ?? null),
      };
    });

    if (items.every((item) => item.addedQuantity === 0)) {
      throw AppError.conflict('None of the products from this order can be added to your cart right now', { items });
    }

    const priceChangedCount = items.filter(
      (item) =>
        item.addedQuantity > 0 &&
        item.currentUnitPrice !== null &&
        Math.round(item.currentUnitPrice * 100) !== Math.round(item.previousUnitPrice * 100),
    ).length;

    return { cart, items, priceChangedCount };
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async getAllOrders(query: AdminOrderListQueryInput): Promise<PaginatedOrdersResponse> {
    const { items, total } = await this.ordersRepository.getAllOrders({
      status: query.status,
      fulfillmentType: query.fulfillmentType,
      search: query.search,
      placedFrom: query.from,
      placedTo: query.to,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return this.toPaginatedResponse(items, total, query);
  }

  /**
   * Sets the pickup branch of a PENDING pickup order. The branch must be an active ERP branch and, for
   * products with ERP branch stock rows, must have enough stock of every line.
   */
  async configurePickup(orderId: string, input: { branchId: string; estimatedReadyAt?: Date }): Promise<OrderDetailResponse> {
    const branch = await this.ordersRepository.getBranch(input.branchId);
    if (!branch) throw AppError.badRequest('Select an active pickup branch');
    await this.ordersRepository.runInTransaction(async (tx) => {
      const affected = await this.ordersRepository.updateOrderStatus(orderId, OrderStatus.PENDING, { status: OrderStatus.PENDING }, tx);
      if (!affected) throw AppError.conflict('Only PENDING orders can change pickup information');
      const order = await this.ordersRepository.getOrderById(orderId, tx);
      if (!order || order.fulfillmentType !== FulfillmentType.PICKUP) throw AppError.badRequest('This is not a pickup order');
      if (order.erpSubmission && ['PROCESSING', 'SUCCEEDED', 'UNKNOWN'].includes(order.erpSubmission.status)) {
        throw AppError.conflict('Pickup information is frozen while ERP submission is in progress or accepted');
      }
      await this.inventoryService.assertBranchCanFulfil(
        branch.id,
        order.items.map((item) => ({ productId: item.productId, quantity: item.quantity, label: item.productName })),
        tx,
      );
      await this.ordersRepository.savePickup({ orderId, branchId: branch.id, branchName: branch.name.slice(0, 120),
        branchAddress: (branch.addressLine ?? '').slice(0, 255), pickupCode: order.pickup?.pickupCode ?? randomBytes(4).toString('hex').toUpperCase(),
        estimatedReadyAt: input.estimatedReadyAt ?? null }, tx);
    });
    return this.toOrderDetailResponse(await this.getOrderOrFail(orderId), 'admin');
  }

  listPickupBranches() { return this.ordersRepository.listBranches(); }

  /**
   * Confirms a PENDING order. Stock was already reserved when the order was placed, so confirmation only
   * checks that every product still exists and, for pickup orders with a branch, that the branch can fulfil it.
   */
  async confirmOrder(adminId: string, orderId: string, note?: string): Promise<OrderDetailResponse> {
    const customerNote = cleanNote(note);
    const pending = await this.ordersRepository.getOrderById(orderId);
    if (!pending) throw AppError.notFound('Order not found');
    if (pending.status !== OrderStatus.PENDING) throw AppError.conflict('Only PENDING orders can be confirmed');
    for (const item of pending.items) {
      if (!item.productId) throw AppError.conflict(`Product for SKU ${item.sku} no longer exists`);
    }
    if (!this.integration) throw AppError.serviceUnavailable('Order ERP integration is not configured');
    // The branch sent to INBUCO (the pickup branch, or the INBUCO delivery branch) must hold the stock (read-only check).
    // A delivery order needs no shipping quote: its fee was fixed from the shipping settings when it was placed.
    const fulfilmentBranchId = pending.fulfillmentType === FulfillmentType.PICKUP
      ? pending.pickup?.branchId
      : await this.integration.deliveryBranchId?.(pending);
    if (fulfilmentBranchId) {
      await this.inventoryService.assertBranchCanFulfil(
        fulfilmentBranchId,
        pending.items.map((item) => ({ productId: item.productId, quantity: item.quantity, label: item.productName })),
      );
    }
    await this.integration.confirm(pending);
    try {
      await this.ordersRepository.runInTransaction(async (tx) => {
        const order = await this.ordersRepository.getOrderById(orderId, tx);

        if (!order) {
          throw AppError.notFound('Order not found');
        }

        if (order.status !== OrderStatus.PENDING) {
          throw AppError.conflict(`Only PENDING orders can be confirmed (current status: ${order.status})`);
        }

        await this.transitionOrThrow(orderId, OrderStatus.PENDING, { status: OrderStatus.CONFIRMED }, tx);

        await this.ordersRepository.clearErpError(orderId, tx);
        await this.recordHistory(
          { orderId, fromStatus: OrderStatus.PENDING, toStatus: OrderStatus.CONFIRMED, note: customerNote, changedBy: adminId,
            source: EventSource.ADMIN, actorType: ActorType.ADMIN },
          tx,
        );
        // INBUCO's approval may have arrived before this commit (it is only recorded while PENDING): the reservation it
        // would have released is released now, exactly like an approval that arrives after CONFIRMED.
        const confirmed = await this.ordersRepository.getOrderById(orderId, tx);
        if (confirmed?.erpSubmission?.erpConfirmedAt) {
          await this.inventoryService.releaseOrderReservation(confirmed, InventoryMovementType.ERP_CONFIRMED, null,
            `Order ${confirmed.orderNumber} confirmed by INBUCO`, tx);
        }
      });

    } catch (error) {
      if ((await this.ordersRepository.getOrderById(orderId))?.status !== OrderStatus.PENDING) throw error;
      const accepted = await this.ordersRepository.recordLocalConfirmationFailure(orderId);
      if (accepted) throw AppError.serviceUnavailable('ERP accepted the order, but local confirmation failed. Retry this order to finish local confirmation without resubmitting to ERP.', {
        reason: 'ERP_ACCEPTED_LOCAL_CONFIRMATION_FAILED',
      });
      throw error;
    }

    const confirmed = await this.respondAndNotify(orderId, OrderStatus.CONFIRMED, customerNote);
    // INBUCO approved the invoice before this confirmation committed (deferred approval): continue to PREPARING now.
    if (confirmed.erpApproval?.status === 'APPROVED') {
      await this.autoPrepare(orderId);
      return this.toOrderDetailResponse(await this.getOrderOrFail(orderId), 'admin');
    }
    return confirmed;
  }

  /**
   * Administrator cancellation of any customer's PENDING, CONFIRMED or PREPARING order (policy 5.1 on the customer's behalf,
   * 5.3, 5.4). `reasonCode` is required by the HTTP contract; `note` becomes the cancel reason text.
   */
  async cancelOrderAsAdmin(adminId: string, orderId: string, note?: string, reasonCode?: CancelReasonCode): Promise<OrderDetailResponse> {
    const customerNote = cleanNote(note);
    const { order } = await this.cancelFlow({
      orderId, actorId: adminId, reasonCode: reasonCode ?? null, reason: note ?? 'Cancelled by admin', customerNote,
    });
    return order;
  }

  /**
   * One cancellation for both actors: replay check, ownership (a foreign order is "not found"), status matrix, then the
   * INBUCO-accepted path (INBUCO is told first) or the local path. The status change itself is a conditional UPDATE, so of
   * any number of simultaneous cancellations / status changes exactly one wins and the others get a 409.
   */
  private async cancelFlow(args: {
    orderId: string;
    actorId: string;
    ownerId?: string;
    reasonCode: CancelReasonCode | null;
    reason: string;
    /** Administrator-entered text that is shown to the customer and sent in the notification (admin cancellations only). */
    customerNote?: string | null;
    idempotency?: { key: string; requestHash: string };
  }): Promise<{ order: OrderDetailResponse; replayed: boolean }> {
    const { orderId, actorId, ownerId, idempotency } = args;
    if (idempotency && ownerId) {
      const replay = await this.replayCancellation(ownerId, orderId, idempotency);
      if (replay) return { order: replay, replayed: true };
    }

    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || (ownerId !== undefined && order.userId !== ownerId)) throw AppError.notFound('Order not found');
    this.assertCancellable(order.status);
    this.assertNotHandedOver(order);

    try {
      // INBUCO already has the order: it must cancel it first (documented outgoing order.cancelled).
      if (order.erpSubmission?.status === 'SUCCEEDED') await this.cancelAcceptedOrder(actorId, order, args);
      else await this.cancelLocalOrder(actorId, order, args);
    } catch (error) {
      // Lost the race on the unique key: the winner's cancellation is the answer.
      const replay = idempotency && ownerId && isUniqueConstraintError(error) ? await this.replayCancellation(ownerId, orderId, idempotency) : null;
      if (replay) return { order: replay, replayed: true };
      throw error;
    }
    return { order: await this.respondAndNotify(orderId, OrderStatus.CANCELLED, args.customerNote ?? null, ownerId ? 'customer' : 'admin'), replayed: false };
  }

  /**
   * Policy 5.1 / 5.2: free cancellation ends when the goods are physically handed to the carrier. A created (registered)
   * shipment is NOT a handover; the first verified carrier-possession status is (shipments.handed_over_at).
   */
  private assertNotHandedOver(order: Pick<OrderDetail, 'shipment'>): void {
    if (!order.shipment?.handedOverAt) return;
    throw AppError.conflict('The order was already handed over to the shipping company and can no longer be cancelled directly. '
      + 'A return can be requested after delivery.', { reason: 'ORDER_HANDED_TO_CARRIER', handedOverAt: order.shipment.handedOverAt });
  }

  private assertCancellable(status: OrderStatus): void {
    if (isCancellableStatus(status)) return;
    throw AppError.conflict(
      status === OrderStatus.CANCELLED
        ? 'This order is already cancelled'
        : `Orders that are ${status} cannot be cancelled`,
      { reason: notCancellableReason(status), currentStatus: status },
    );
  }

  /** The cancelled order a committed record points to; 409 when the key was used for a different request; null when unused. */
  private async replayCancellation(userId: string, orderId: string, idempotency: { key: string; requestHash: string }): Promise<OrderDetailResponse | null> {
    const record = await this.ordersRepository.findIdempotencyRecord(userId, IdempotencyScope.ORDERS_CANCEL, idempotency.key);
    if (!record) return null;
    if (record.requestHash !== idempotency.requestHash) throw idempotencyKeyConflict('cancellation');
    const order = await this.ordersRepository.getOrderById(record.resourceId);
    if (!order || order.userId !== userId) throw AppError.internal('Order could not be loaded');
    return this.toOrderDetailResponse(order, 'customer');
  }

  /**
   * Logestechs reported DELIVERED_TO_RECIPIENT (verified carrier delivery): PREPARING or OUT_FOR_DELIVERY -> DELIVERED, which
   * opens the 24-hour completion window. Idempotent: an order that is already DELIVERED (or further) is left untouched, so a
   * duplicate or late delivery event never restarts the window. Cancelled orders are never reopened.
   */
  async applyProviderDelivery(orderId: string, event: { providerEventId?: string | null; occurredAt?: Date } = {}): Promise<OrderDetailResponse | null> {
    const order = await this.getOrderOrFail(orderId);
    if (order.fulfillmentType !== FulfillmentType.DELIVERY) return null;
    if (order.status !== OrderStatus.OUT_FOR_DELIVERY && order.status !== OrderStatus.PREPARING) return null;
    return this.updateOrderStatus(null, orderId, { status: OrderStatus.DELIVERED, internalNote: 'Delivered (Logestechs: DELIVERED_TO_RECIPIENT)' }, null,
      { source: EventSource.LOGESTECHS, actorType: ActorType.PROVIDER, fromCarrier: true, providerEventId: event.providerEventId ?? null, occurredAt: event.occurredAt });
  }

  /** First verified carrier possession: PREPARING -> OUT_FOR_DELIVERY (the goods left the store). Idempotent and forward-only. */
  async applyProviderHandover(orderId: string, event: { providerEventId?: string | null; rawStatus: string }): Promise<OrderDetailResponse | null> {
    const order = await this.getOrderOrFail(orderId);
    if (order.fulfillmentType !== FulfillmentType.DELIVERY || order.status !== OrderStatus.PREPARING) return null;
    return this.updateOrderStatus(null, orderId, { status: OrderStatus.OUT_FOR_DELIVERY, internalNote: `Handed over to Logestechs (${event.rawStatus})` }, null,
      { source: EventSource.LOGESTECHS, actorType: ActorType.PROVIDER, fromCarrier: true, providerEventId: event.providerEventId ?? null });
  }

  /**
   * Records a carrier event on the order timeline (deduplicated by `dedupeKey`) and, for customer-relevant events, notifies the
   * customer. Exceptions are administrator-only and never change the order status.
   */
  async recordShipmentEvent(orderId: string, event: {
    type: 'SHIPMENT_CREATED' | 'SHIPMENT_UPDATE' | 'SHIPMENT_EXCEPTION' | 'SHIPMENT_CREATION_FAILED';
    dedupeKey: string; rawStatus?: string | null; normalized?: string | null; customerVisible: boolean; internalNote?: string | null;
    customerNote?: string | null; providerEventId?: string | null; notify?: OrderLifecycleEvent;
  }): Promise<boolean> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order) return false;
    const written = await this.ordersRepository.runInTransaction((tx) => this.recordHistory({
      orderId, fromStatus: order.status, toStatus: order.status, eventType: event.type, customerVisible: event.customerVisible,
      note: event.customerNote ?? null, internalNote: event.internalNote?.slice(0, 500) ?? null, source: EventSource.LOGESTECHS,
      actorType: ActorType.PROVIDER, providerEventId: event.providerEventId ?? null, dedupeKey: event.dedupeKey.slice(0, 191),
      metadata: { rawStatus: event.rawStatus ?? null, normalizedStatus: event.normalized ?? null },
    }, tx, event.notify));
    if (written && event.notify) await this.notifyLifecycle(order, event.notify);
    return written;
  }

  /**
   * The carrier returned an expected delivery date (after creation or a status read). Recorded once per distinct date on the
   * timeline and announced to the customer; a repeated value is a no-op. Never invented: only the provider's value is used.
   */
  async recordExpectedDelivery(orderId: string, expectedDeliveryDate: string): Promise<boolean> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.status === OrderStatus.CANCELLED) return false;
    const lifecycle: OrderLifecycleEvent = { kind: 'EXPECTED_DELIVERY', expectedDeliveryDate };
    const written = await this.ordersRepository.runInTransaction((tx) => this.recordHistory({
      orderId, fromStatus: order.status, toStatus: order.status, eventType: OrderEventType.EXPECTED_DELIVERY_UPDATED,
      source: EventSource.LOGESTECHS, actorType: ActorType.PROVIDER, dedupeKey: `expected-delivery:${orderId}:${expectedDeliveryDate}`,
      metadata: { expectedDeliveryDate },
    }, tx, lifecycle));
    if (written) await this.notifyLifecycle(order, lifecycle);
    return written;
  }

  /**
   * Cancels an order INBUCO accepted (PENDING after a failed local confirmation, CONFIRMED or PREPARING): order.cancelled is
   * sent to INBUCO first and the order is cancelled locally only after INBUCO answered PROCESSED. Goods that left the
   * store (READY_FOR_PICKUP, OUT_FOR_DELIVERY) and finished orders cannot be cancelled. If the local step fails after
   * INBUCO cancelled, retrying does not resend (the accepted cancellation is remembered) and only finishes locally.
   */
  private async cancelAcceptedOrder(adminId: string, order: OrderDetail, cancel: CancelArgs): Promise<void> {
    if (!this.integration?.cancel) throw AppError.serviceUnavailable('ERP cancellation is not configured');
    // A live Logestechs package is cancelled first; a provider rejection stops here and leaves the order untouched.
    await this.shipments?.cancelForOrder(order.id);
    await this.integration.cancel(order.id);
    await this.ordersRepository.runInTransaction(async (tx) => {
      await this.claimCancelKey(cancel, tx);
      const current = await this.ordersRepository.getOrderById(order.id, tx);
      if (!current) throw AppError.notFound('Order not found');
      if (current.status === OrderStatus.CANCELLED) return; // INBUCO's own order.cancelled arrived first
      this.assertCancellable(current.status);
      this.assertNotHandedOver(current);
      await this.cancelWithSideEffects(current, adminId, cancel.reason, `Order ${current.orderNumber} cancelled`, tx, cancel.reasonCode, this.cancelHistory(cancel));
    });
  }

  /** Cancels an order INBUCO has not accepted (nothing to tell the ERP). Locks the row first, like integration/configuration. */
  private async cancelLocalOrder(actorId: string, order: OrderDetail, cancel: CancelArgs): Promise<void> {
    await this.ordersRepository.runInTransaction(async (tx) => {
      // First statement: claims (user, scope, key); a duplicate fails here and the record rolls back with the cancellation.
      await this.claimCancelKey(cancel, tx);
      // Takes the row lock before reading submission state; zero rows means another operation changed the status.
      const locked = await this.ordersRepository.updateOrderStatus(order.id, order.status, { status: order.status }, tx);
      if (locked === 0) {
        // Another cancellation or status change won the race: report what the order is now.
        const now = await this.ordersRepository.getOrderById(order.id, tx);
        if (now) this.assertCancellable(now.status);
        throw AppError.conflict('Order status was changed by another operation, please retry');
      }
      const current = await this.ordersRepository.getOrderById(order.id, tx);
      if (!current) throw AppError.notFound('Order not found');
      this.assertCancellable(current.status);
      this.assertNotHandedOver(current);
      if (current.erpSubmission && ['PROCESSING', 'SUCCEEDED', 'UNKNOWN'].includes(current.erpSubmission.status)) {
        throw AppError.conflict('ERP submission must be reconciled before cancellation');
      }
      await this.cancelWithSideEffects(current, actorId, cancel.reason, `Order ${current.orderNumber} cancelled`, tx, cancel.reasonCode, this.cancelHistory(cancel));
    });
  }

  private async claimCancelKey(cancel: CancelArgs, tx: Prisma.TransactionClient): Promise<void> {
    if (!cancel.idempotency || !cancel.ownerId) return;
    await this.ordersRepository.createIdempotencyRecord(
      { id: generateUuidV7(), userId: cancel.ownerId, scope: IdempotencyScope.ORDERS_CANCEL, key: cancel.idempotency.key,
        requestHash: cancel.idempotency.requestHash, resourceId: cancel.orderId },
      tx,
    );
  }

  /**
   * Shared cancellation effects: status CANCELLED (+ history), pending payment cancelled, loyalty points returned, coupon
   * use released, and whatever reservation the order still holds released. Returns the released units.
   * Payment: a still-PENDING (cash on delivery, nothing collected) payment is CANCELLED; a payment that was already PAID is
   * left untouched (see `cancellation.refundRequired`): paying money back belongs to the refund flow, not to cancellation.
   */
  /** History text of a cancellation: the customer's own reason, or the administrator's note; internal otherwise. */
  private cancelHistory(cancel: CancelArgs): CancelHistory {
    // Customer cancellation: the customer's own reason is theirs to see. Admin: only an explicitly entered note is customer-facing.
    if (cancel.ownerId !== undefined) return { note: cancel.reason.slice(0, 255), internalNote: null, source: EventSource.CUSTOMER, actorType: ActorType.CUSTOMER };
    // The administrator's free text that was not marked customer-facing stays internal.
    return { note: cancel.customerNote ?? null, internalNote: cancel.customerNote ? null : cancel.reason.slice(0, 500), source: EventSource.ADMIN, actorType: ActorType.ADMIN };
  }

  private async cancelWithSideEffects(order: OrderDetail, actorId: string | null, note: string, movementNote: string,
    tx: Prisma.TransactionClient, reasonCode: CancelReasonCode | null = null,
    history: CancelHistory = { note: note.slice(0, 255), internalNote: null }): Promise<number> {
    await this.transitionOrThrow(order.id, order.status, {
      status: OrderStatus.CANCELLED, cancelledAt: new Date(), cancelReason: note.slice(0, 255), cancelReasonCode: reasonCode,
    }, tx);
    await this.ordersRepository.updateOrderPayments(order.id, PaymentStatus.PENDING, { status: PaymentStatus.CANCELLED }, tx);
    await this.loyaltyService.reverseOrder(order, actorId, tx);
    await this.couponsService.releaseForOrder(order.id, tx);
    const released = await this.inventoryService.releaseOrderReservation(order, InventoryMovementType.ORDER_CANCELLED, actorId, movementNote, tx);
    await this.recordHistory({
      orderId: order.id, fromStatus: order.status, toStatus: OrderStatus.CANCELLED, note: history.note, internalNote: history.internalNote,
      changedBy: actorId, reasonCode, source: history.source ?? EventSource.SYSTEM, actorType: history.actorType ?? ActorType.SYSTEM,
    }, tx);
    // A cancelled order never auto-completes (defensive: cancellable statuses never have a completion job).
    await this.jobs?.cancel(`order-complete:${order.id}`, 'Order cancelled', tx);
    return sumOf(released);
  }

  /**
   * Advances a confirmed order along its lifecycle (administrator, carrier, customer confirmation, automatic steps).
   * Reaching DELIVERED / PICKED_UP marks the cash-on-delivery payment as PAID (existing invariant), records the actual receipt
   * time (the after-sales policy anchor) and either completes the order (pickup collection, customer confirmation) or opens the
   * 24-hour completion window with a durable ORDER_AUTO_COMPLETE job (verified delivery).
   */
  async updateOrderStatus(
    adminId: string | null,
    orderId: string,
    input: UpdateOrderStatusInput,
    paymentCollectorId: string | null = adminId,
    context: TransitionContext = {},
  ): Promise<OrderDetailResponse> {
    const customerNote = cleanNote(input.note);
    const source = context.source ?? (adminId ? EventSource.ADMIN : EventSource.SYSTEM);
    const actorType = context.actorType ?? (adminId ? ActorType.ADMIN : ActorType.SYSTEM);
    if (input.status === OrderStatus.OUT_FOR_DELIVERY && !context.fromCarrier) {
      const order = await this.getOrderOrFail(orderId);
      if (order.fulfillmentType !== FulfillmentType.DELIVERY || order.status !== OrderStatus.PREPARING) {
        throw AppError.conflict('Only preparing delivery orders can be dispatched');
      }
      if (!this.integration) throw AppError.serviceUnavailable('Shipment integration is not configured');
      await this.integration.ensureShipment(order);
    }
    let autoCompleteDueAt: Date | null = null;
    let completedNow = false;
    await this.ordersRepository.runInTransaction(async (tx) => {
      const order = await this.ordersRepository.getOrderById(orderId, tx);

      if (!order) {
        throw AppError.notFound('Order not found');
      }

      const transitions = order.fulfillmentType === FulfillmentType.PICKUP
        ? { CONFIRMED: OrderStatus.PREPARING, PREPARING: OrderStatus.READY_FOR_PICKUP, READY_FOR_PICKUP: OrderStatus.PICKED_UP }
        : ADMIN_STATUS_TRANSITIONS;
      const next = (transitions as Partial<Record<OrderStatus, OrderStatus>>)[order.status];
      // The carrier may report the delivery of a package whose handover scan was never received: PREPARING -> DELIVERED.
      const carrierSkip = context.fromCarrier && order.status === OrderStatus.PREPARING && input.status === OrderStatus.DELIVERED;
      if (next !== input.status && !carrierSkip) {
        const hint =
          order.status === OrderStatus.PENDING && input.status === OrderStatus.CONFIRMED
            ? ' Use PATCH /orders/:id/confirm to confirm an order.'
            : '';
        throw AppError.conflict(`Invalid status transition from ${order.status} to ${input.status}.${hint}`, {
          currentStatus: order.status,
          allowedNextStatus: next ?? null,
        });
      }

      const now = new Date();
      const isDelivered = input.status === OrderStatus.DELIVERED || input.status === OrderStatus.PICKED_UP;
      const receivedAt = context.occurredAt && context.occurredAt.getTime() <= now.getTime() ? context.occurredAt : now;

      // ERP approval gate (Delivery and Pickup alike): CONFIRMED -> PREPARING needs INBUCO's order.confirmed first.
      // The same-status write takes the row lock, so an approval webhook and this transition serialize; the approval is
      // read AFTER the lock. Throwing rolls the transaction back: the order is left exactly as it was.
      if (order.status === OrderStatus.CONFIRMED && input.status === OrderStatus.PREPARING) {
        await this.transitionOrThrow(orderId, OrderStatus.CONFIRMED, { status: OrderStatus.CONFIRMED }, tx);
        const locked = await this.ordersRepository.getOrderById(orderId, tx);
        if (!locked?.erpSubmission?.erpConfirmedAt) throw erpApprovalRequired(order.status);
      }

      const lifecycle: Prisma.OrderUncheckedUpdateManyInput = {};
      if (isDelivered) {
        lifecycle.completedAt = now;
        lifecycle.receivedAt = receivedAt;
        if (input.status === OrderStatus.PICKED_UP) {
          // Verified collection at the branch completes a pickup order; there is no carrier window.
          Object.assign(lifecycle, { finalizedAt: now, completionSource: CompletionSource.PICKUP_COLLECTION });
          completedNow = true;
        } else if (context.customerConfirmation) {
          Object.assign(lifecycle, { finalizedAt: now, completionSource: CompletionSource.CUSTOMER_CONFIRMATION, receiptConfirmedAt: now });
          completedNow = true;
        } else {
          autoCompleteDueAt = new Date(receivedAt.getTime() + autoCompleteWindowMs());
          lifecycle.autoCompleteDueAt = autoCompleteDueAt;
          if (context.providerEventId) lifecycle.deliveryEventRef = context.providerEventId.slice(0, 191);
        }
      }

      await this.transitionOrThrow(orderId, order.status, { status: input.status, ...lifecycle }, tx);

      if (input.status === OrderStatus.READY_FOR_PICKUP) {
        await this.ordersRepository.updatePickup(orderId, { readyAt: now }, tx);
      }
      if (input.status === OrderStatus.PICKED_UP) {
        await this.ordersRepository.updatePickup(orderId, { pickedUpAt: now }, tx);
      }
      if (input.status === OrderStatus.OUT_FOR_DELIVERY) {
        await this.ordersRepository.updateOrderDelivery(orderId, { dispatchedAt: now }, tx);
      }

      if (isDelivered) {
        await this.ordersRepository.updateOrderDelivery(orderId, { deliveredAt: receivedAt }, tx);
        await this.ordersRepository.updateOrderPayments(
          orderId,
          PaymentStatus.PENDING,
          { status: PaymentStatus.PAID, paidAt: now, collectedBy: paymentCollectorId },
          tx,
        );
        await this.loyaltyService.awardForDeliveredOrder(order, adminId, tx);
      }

      await this.recordHistory(
        {
          orderId,
          fromStatus: order.status,
          toStatus: input.status,
          note: customerNote,
          internalNote: input.internalNote?.slice(0, 500) ?? null,
          changedBy: adminId,
          source,
          actorType,
          providerEventId: context.providerEventId ?? null,
          ...(context.metadata !== undefined && { metadata: context.metadata }),
        },
        tx,
      );
      if (completedNow && input.status === OrderStatus.DELIVERED) {
        // Customer-declared receipt completes the order in the same step: one timeline entry, no second notification.
        await this.recordHistory({
          orderId, fromStatus: OrderStatus.DELIVERED, toStatus: OrderStatus.DELIVERED, eventType: OrderEventType.ORDER_COMPLETED,
          changedBy: adminId, source, actorType, dedupeKey: `order-completed:${orderId}`, internalNote: 'Customer confirmed receipt',
          metadata: { completionSource: CompletionSource.CUSTOMER_CONFIRMATION },
        }, tx);
      }
      if (autoCompleteDueAt && this.jobs) {
        // Deduplicated: a duplicate delivery event can never schedule a second job or move this deadline.
        await this.jobs.enqueue(JobType.ORDER_AUTO_COMPLETE, `order-complete:${orderId}`, { orderId }, { runAt: autoCompleteDueAt, maxAttempts: 10 }, tx);
      }
    });

    const response = await this.respondAndNotify(orderId, input.status, customerNote, context.customerConfirmation ? 'customer' : 'admin');
    if (input.status === OrderStatus.PREPARING) await this.publishPreparing(response, adminId);
    return response;
  }

  /** order.preparing is the hand-off to the (optional) Logestechs shipment creation; a failing subscriber never fails the update. */
  private async publishPreparing(order: OrderDetailResponse, adminId: string | null): Promise<void> {
    if (!this.events) return;
    try {
      await this.events.publishOrderPreparing({
        type: 'order.preparing', orderId: order.id, orderNumber: order.orderNumber, fulfillmentType: order.fulfillmentType,
        source: adminId ? 'ADMIN_STATUS_UPDATE' : 'SYSTEM', erpInvoiceNumber: order.erpApproval?.invoiceNumber ?? null, occurredAt: new Date(),
      });
    } catch (error) {
      logger.error(`order.preparing publication failed for order ${order.orderNumber}`, error instanceof Error ? error.message : undefined);
    }
  }

  /**
   * Automatic CONFIRMED -> PREPARING after INBUCO approved the invoice (order.confirmed). Runs in one transaction with the
   * outbox rows it needs (customer notification, Logestechs shipment creation for DELIVERY orders). Idempotent and forward-only:
   *  - CONFIRMED with an approval   -> APPLIED
   *  - PENDING (approval arrived before the local confirmation committed) -> WAITING (the deferred job retries)
   *  - PREPARING or later / CANCELLED -> NOT_APPLICABLE (never regressed, never reopened)
   */
  async autoPrepare(orderId: string): Promise<'APPLIED' | 'WAITING' | 'NOT_APPLICABLE'> {
    const outcome = await this.ordersRepository.runInTransaction(async (tx) => {
      await this.ordersRepository.lockOrder(orderId, tx);
      const order = await this.ordersRepository.getOrderById(orderId, tx);
      if (!order) return 'NOT_APPLICABLE' as const;
      if (order.status === OrderStatus.PENDING) return order.erpSubmission?.erpConfirmedAt ? 'WAITING' as const : 'NOT_APPLICABLE' as const;
      if (order.status !== OrderStatus.CONFIRMED || !order.erpSubmission?.erpConfirmedAt) return 'NOT_APPLICABLE' as const;
      await this.prepareAfterErpApproval(order, tx);
      return 'APPLIED' as const;
    });
    if (outcome === 'APPLIED') await this.afterAutoPrepare(orderId);
    return outcome;
  }

  /** The in-transaction part of the automatic PREPARING step (row already locked by the caller). */
  private async prepareAfterErpApproval(order: OrderDetail, tx: Prisma.TransactionClient): Promise<void> {
    const invoice = order.erpSubmission?.erpInvoice as { number?: unknown; id?: unknown } | null | undefined;
    const invoiceNumber = typeof invoice?.number === 'string' ? invoice.number : null;
    await this.transitionOrThrow(order.id, OrderStatus.CONFIRMED, { status: OrderStatus.PREPARING }, tx);
    await this.recordHistory({
      orderId: order.id, fromStatus: OrderStatus.CONFIRMED, toStatus: OrderStatus.PREPARING, source: EventSource.INBUCO,
      actorType: ActorType.PROVIDER, internalNote: `INBUCO approved the invoice${invoiceNumber ? ` ${invoiceNumber}` : ''}; moved to PREPARING automatically`,
      metadata: { erpInvoiceNumber: invoiceNumber, erpInvoiceId: typeof invoice?.id === 'string' ? invoice.id : null },
      dedupeKey: `auto-preparing:${order.id}`,
    }, tx);
    if (order.fulfillmentType === FulfillmentType.DELIVERY && this.jobs) {
      await this.jobs.enqueue(JobType.SHIPMENT_CREATE, `shipment-create:${order.id}`, { orderId: order.id }, { maxAttempts: 6 }, tx);
    }
  }

  /** After the automatic PREPARING commit: notify, hand the shipment job to a worker now, publish order.preparing. */
  private async afterAutoPrepare(orderId: string): Promise<void> {
    const response = await this.respondAndNotify(orderId, OrderStatus.PREPARING);
    this.jobs?.kick(`shipment-create:${orderId}`);
    await this.publishPreparing(response, null);
  }

  // ---------------------------------------------------------------------------
  // INBUCO notifications (Phase 3)
  // ---------------------------------------------------------------------------

  /**
   * INBUCO order.confirmed = the ERP APPROVAL (invoice approval) of an order ORE CARE submitted with order.created.
   * The approval time, invoice and branch are recorded (first values kept) and, for a CONFIRMED order, the order moves to
   * PREPARING automatically in the same transaction, together with the durable outbox rows for the customer notification and
   * (DELIVERY only) the Logestechs shipment creation. Ordering / duplicates:
   *  - PENDING (the approval arrived before the local confirmation committed): recorded, and a deferred ORDER_AUTO_PREPARE job
   *    finishes the step once the confirmation commits (the confirmation itself also continues to PREPARING);
   *  - PREPARING or later: recorded only (never regressed); CANCELLED: ignored (never reopened);
   *  - a repeated approval changes nothing (ALREADY_APPLIED).
   * The local reservation still held by a confirmed order is released (INBUCO owns the stock deduction).
   * Throws 404 for an unknown order and 409 when the notification does not match the order or it was never submitted.
   */
  async applyErpConfirmation(input: ErpOrderNotification & { branchId?: string | null; invoice?: Prisma.InputJsonValue | null }): Promise<ErpOrderEventOutcome> {
    const outcome = await this.ordersRepository.runInTransaction(async (tx): Promise<ErpOrderEventOutcome> => {
      const order = await this.lockErpNotifiedOrder(input, tx);
      if (order.status === OrderStatus.CANCELLED) {
        return { outcome: 'IGNORED', status: order.status, orderNumber: order.orderNumber, reason: 'ORDER_ALREADY_CANCELLED' };
      }
      const alreadyApplied = !!order.erpSubmission?.erpConfirmedAt;
      let released = 0;
      if (order.status !== OrderStatus.PENDING) {
        released = sumOf(await this.inventoryService.releaseOrderReservation(order, InventoryMovementType.ERP_CONFIRMED, null,
          `Order ${order.orderNumber} confirmed by INBUCO`, tx));
      }
      if (!alreadyApplied) {
        await this.ordersRepository.recordErpConfirmation(order.id,
          { confirmedAt: new Date(), invoice: input.invoice ?? null, branchId: input.branchId ?? null }, tx);
      }
      if (order.status === OrderStatus.CONFIRMED) {
        const approved = await this.ordersRepository.getOrderById(order.id, tx);
        await this.prepareAfterErpApproval(approved ?? order, tx);
        return { outcome: 'APPLIED', status: OrderStatus.PREPARING, orderNumber: order.orderNumber, released, fulfillmentType: order.fulfillmentType };
      }
      if (order.status === OrderStatus.PENDING && this.jobs) {
        await this.jobs.enqueue(JobType.ORDER_AUTO_PREPARE, `auto-prepare:${order.id}`, { orderId: order.id },
          { runAt: new Date(Date.now() + 30_000), maxAttempts: 12 }, tx);
      }
      return { outcome: alreadyApplied ? 'ALREADY_APPLIED' : 'RECORDED', status: order.status, orderNumber: order.orderNumber,
        released, fulfillmentType: order.fulfillmentType };
    });
    if (outcome.outcome === 'APPLIED') await this.afterAutoPrepare(input.orderId);
    return outcome;
  }

  /**
   * INBUCO order.cancelled ("the company rejected it"): PENDING, CONFIRMED or PREPARING -> CANCELLED with the same side
   * effects as a local cancellation (payment cancelled, loyalty points returned, coupon use released, remaining local
   * reservation released). Already-cancelled orders are a no-op; orders that left the store (OUT_FOR_DELIVERY,
   * READY_FOR_PICKUP) or finished (DELIVERED, PICKED_UP) are never changed.
   */
  async applyErpCancellation(input: ErpOrderNotification & { reason?: string | null }): Promise<ErpOrderEventOutcome> {
    const reason = input.reason?.replace(/\s+/g, ' ').trim().slice(0, 200) || null;
    const outcome = await this.ordersRepository.runInTransaction(async (tx): Promise<ErpOrderEventOutcome> => {
      const order = await this.lockErpNotifiedOrder(input, tx);
      if (order.status === OrderStatus.CANCELLED) {
        return { outcome: 'ALREADY_APPLIED', status: order.status, orderNumber: order.orderNumber };
      }
      if (!ERP_CANCELLABLE_STATUSES.includes(order.status)) {
        return { outcome: 'IGNORED', status: order.status, orderNumber: order.orderNumber, reason: 'ORDER_NOT_CANCELLABLE' };
      }
      const now = new Date();
      const released = await this.cancelWithSideEffects(order, null, `Cancelled by INBUCO${reason ? `: ${reason}` : ''}`,
        `Order ${order.orderNumber} cancelled by INBUCO`, tx, null,
        { note: null, internalNote: `Cancelled by INBUCO${reason ? `: ${reason}` : ''}`.slice(0, 500), source: EventSource.INBUCO, actorType: ActorType.PROVIDER });
      await this.ordersRepository.recordErpCancellation(order.id, { cancelledAt: now, reason }, tx);
      return { outcome: 'APPLIED', status: OrderStatus.CANCELLED, orderNumber: order.orderNumber, released };
    });
    if (outcome.outcome === 'APPLIED') await this.respondAndNotify(input.orderId, OrderStatus.CANCELLED);
    return outcome;
  }

  /**
   * The INBUCO `orderId` is the ORE CARE order id sent as `order.id` in order.created, and `orderNumber` must match the
   * order number sent with it. The row is locked (same-status write) so notifications serialize with admin actions.
   */
  private async lockErpNotifiedOrder(input: ErpOrderNotification, tx: Prisma.TransactionClient): Promise<OrderDetail> {
    const current = await this.ordersRepository.getOrderById(input.orderId, tx);
    if (!current) throw AppError.notFound('Order not found', { reason: 'UNKNOWN_ORDER' });
    if (input.orderNumber && input.orderNumber !== current.orderNumber) {
      throw AppError.conflict('The notification order number does not match the order', { reason: 'ORDER_MISMATCH' });
    }
    if (!current.erpSubmission || !['SUCCEEDED', 'UNKNOWN'].includes(current.erpSubmission.status)) {
      throw AppError.conflict('This order was never accepted by INBUCO through order.created', { reason: 'ORDER_NOT_SUBMITTED' });
    }
    await this.transitionOrThrow(current.id, current.status, { status: current.status }, tx);
    const order = await this.ordersRepository.getOrderById(input.orderId, tx);
    if (!order) throw AppError.notFound('Order not found', { reason: 'UNKNOWN_ORDER' });
    return order;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Cart, address and pricing shared by order preview and creation, in integer cents:
   * subtotal (products after product discounts) − coupon discount + delivery fee (after a
   * free-delivery coupon) − loyalty discount = total.
   * The delivery fee is always priced here from the CURRENT shipping settings; nothing the client sends (no shipping,
   * fee or total field exists in the request) can influence it. Order creation persists it in `orders.delivery_fee`.
   */
  private async prepareCheckout(userId: string, input: CreateOrderInput, orderId: string) {
    const cart = await this.ordersRepository.getCartForCheckout(userId);

    if (!cart || cart.items.length === 0) {
      throw AppError.badRequest('Cart is empty');
    }

    this.assertCartItemsOrderable(cart.items);
    this.assertExpectedCoupon(cart.coupon?.code ?? null, input.couponCode);

    // The single fulfilment decision for both preview and order creation.
    const fulfillmentType = input.fulfillmentType ?? FulfillmentType.DELIVERY;
    const pickup = fulfillmentType === FulfillmentType.PICKUP;
    if (!pickup && !input.addressId) throw AppError.badRequest('Address ID is required for delivery');
    const address = pickup ? null : await this.ordersRepository.getAddressById(input.addressId!);
    if (!pickup) {
      if (!address || address.userId !== userId) throw AppError.notFound('Address not found');
      this.assertAddressDeliverable(address);
    }

    const lines = cart.items.map((item) => this.toOrderItemData(orderId, item));
    const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    // The free-shipping threshold is compared with the products subtotal (before coupon, loyalty and fees).
    const shipping = await this.quoteShipping(fulfillmentType, subtotalCents);
    // A FREE_DELIVERY coupon waives this fee below.
    const baseDeliveryFeeCents = shipping.feeCents;

    const coupon: CheckoutCouponQuote | null = cart.couponId
      ? await this.couponsService.quoteForCheckout({
          couponId: cart.couponId,
          userId,
          subtotalCents,
          deliveryFeeCents: baseDeliveryFeeCents,
        })
      : null;
    const discountCents = coupon?.discountCents ?? 0;
    const deliveryFeeCents = baseDeliveryFeeCents - (coupon?.deliveryDiscountCents ?? 0);

    const payableCents = subtotalCents - discountCents + deliveryFeeCents;
    const loyalty = await this.loyaltyService.quoteCheckout(userId, {
      payableCents,
      eligibleCents: subtotalCents - discountCents,
      requestedPoints: input.loyaltyPoints ?? 0,
    });
    const totalCents = payableCents - loyalty.discountCents;

    return {
      fulfillmentType,
      cart,
      address,
      lines,
      subtotalCents,
      baseDeliveryFeeCents,
      deliveryFeeCents,
      discountCents,
      coupon,
      loyalty,
      totalCents,
      shipping,
    };
  }

  private async quoteShipping(fulfillmentType: FulfillmentType, subtotalCents: number): Promise<ShippingQuote> {
    if (!this.shipping) throw AppError.serviceUnavailable('Shipping pricing is not configured');
    return this.shipping.quote({ fulfillmentType, qualifyingAmountCents: subtotalCents });
  }

  /** A checkout page that showed a different coupon (or none) must be refreshed before ordering. */
  private assertExpectedCoupon(cartCode: string | null, expected: string | null | undefined): void {
    if (expected === undefined || expected === cartCode) return;
    throw AppError.conflict('Your coupon changed. Please review your checkout before placing the order.', {
      reason: 'COUPON_CHANGED',
      couponCode: cartCode,
    });
  }

  private assertCartItemsOrderable(items: CheckoutCartItem[]): void {
    const problems: UnavailableCartItem[] = [];

    for (const item of items) {
      const { product } = item;
      const sku = snapshotSku(product);
      const orderable =
        product.deletedAt === null &&
        product.status === ProductStatus.ACTIVE &&
        resolveProductPricing(product).price > 0;

      if (!orderable) {
        problems.push({ cartItemId: item.id, sku, reason: 'UNAVAILABLE' });
        continue;
      }

      const available = Math.max(0, (product.inventory?.erpAvailable ?? 0) - (product.inventory?.reservedQuantity ?? 0));
      if (item.quantity > available) {
        problems.push({
          cartItemId: item.id,
          sku,
          reason: 'INSUFFICIENT_STOCK',
          available,
          requested: item.quantity,
        });
      }
    }

    if (problems.length > 0) {
      throw AppError.conflict('Some items in your cart are unavailable', { items: problems });
    }
  }

  private assertAddressDeliverable(address: CheckoutAddress): void {
    const { area } = address;
    if (!area.isActive || !area.isDeliverable || !area.city.isActive) {
      throw AppError.badRequest('Selected address is not available for delivery');
    }
    if (!address.shortAddress) {
      throw AppError.badRequest('The selected address has no short address (SPL); edit the address and add it', { reason: 'SHORT_ADDRESS_REQUIRED' });
    }
  }

  private toOrderItemData(
    orderId: string,
    item: CheckoutCartItem,
  ): Prisma.OrderItemCreateManyInput & { lineTotalCents: number } {
    const { product } = item;
    const pricing = resolveProductPricing(product);
    const unitPriceCents = toCents(pricing.price);
    const lineTotalCents = unitPriceCents * item.quantity;

    return {
      id: generateUuidV7(),
      orderId,
      productId: product.id,
      productName: product.name,
      brandName: product.brand?.name ?? '',
      sku: snapshotSku(product),
      sizeLabel:
        product.sizeValue !== null && product.sizeUnit !== null
          ? `${Number(product.sizeValue)} ${product.sizeUnit}`
          : null,
      keyIngredient: product.keyIngredient,
      imageUrl: product.images[0]?.url ?? null,
      unitPrice: fromCents(unitPriceCents),
      originalUnitPrice: pricing.compareAtPrice,
      quantity: item.quantity,
      lineTotal: fromCents(lineTotalCents),
      lineTotalCents,
    };
  }

  private async reserveStockForLine(
    orderNumber: string,
    orderId: string,
    userId: string,
    line: Prisma.OrderItemCreateManyInput,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const item = { productId: line.productId as string, sku: line.sku, quantity: line.quantity };
    try {
      await this.inventoryService.applyStockMovement(
        {
          productId: item.productId,
          type: InventoryMovementType.SALE,
          quantity: item.quantity,
          performedBy: userId,
          orderId,
          note: `Order ${orderNumber} placed`,
        },
        tx,
      );
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 409 && error.details !== undefined) {
        throw AppError.conflict(`Insufficient stock for SKU ${item.sku}`, {
          sku: item.sku,
          ...(error.details as Record<string, unknown>),
        });
      }
      if (error instanceof AppError && (error.statusCode === 400 || error.statusCode === 404)) {
        throw AppError.conflict(`Product for SKU ${item.sku} is no longer available`);
      }
      throw error;
    }
  }

  private async transitionOrThrow(
    orderId: string,
    fromStatus: OrderStatus,
    data: Prisma.OrderUncheckedUpdateManyInput,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const affected = await this.ordersRepository.updateOrderStatus(orderId, fromStatus, data, tx);
    if (affected === 0) {
      throw AppError.conflict('Order status was changed by another operation, please retry');
    }
  }

  private async getOrderOrFail(orderId: string): Promise<OrderDetail> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order) {
      throw AppError.internal('Order could not be loaded');
    }
    return order;
  }

  /** Called only after the transaction committed; the notification cannot affect the order. */
  private async respondAndNotify(orderId: string, status: OrderStatus, note: string | null = null, audience: 'customer' | 'admin' = 'admin'): Promise<OrderDetailResponse> {
    const order = await this.getOrderOrFail(orderId);
    await this.notifyOrderStatus(order, status, note);
    return this.toOrderDetailResponse(order, audience);
  }

  /** `note` is the customer-facing note stored with this transition's history row. One notification per (order, status). */
  private async notifyOrderStatus(order: OrderDetail, status: OrderStatus, note: string | null = null): Promise<void> {
    if (!this.notifications) return;
    try {
      const notification = buildOrderStatusNotification(this.notificationSubject(order), status, note);
      if (notification) await this.notifications.notifySafely(notification);
    } catch (error) {
      logger.error(`Failed to notify order ${order.id} status ${status}`, error);
    }
  }

  private async notifyLifecycle(order: OrderDetail, lifecycle: OrderLifecycleEvent): Promise<void> {
    if (!this.notifications) return;
    try {
      await this.notifications.notifySafely(buildOrderLifecycleNotification(order, lifecycle));
    } catch (error) {
      logger.error(`Failed to notify order ${order.id} ${lifecycle.kind}`, error);
    }
  }

  private notificationSubject(order: OrderDetail) {
    return { ...order, expectedDeliveryDate: expectedDeliveryDateOf(order.shipment?.expectedDeliveryKind, order.shipment?.expectedDeliveryAt) };
  }

  /**
   * One order history row plus, for customer-notified events, its durable ORDER_NOTIFICATION outbox job in the SAME
   * transaction. The notification sent right after the commit is the fast path; the job guarantees the customer is notified
   * even if the process stops between the commit and that call (the job then finds the notification by its event key, or
   * creates it). Rows with a `dedupeKey` are written once per logical event. Returns false for a duplicate.
   */
  private async recordHistory(data: HistoryInput, tx: Prisma.TransactionClient, lifecycle?: OrderLifecycleEvent): Promise<boolean> {
    const row = { eventType: OrderEventType.STATUS_CHANGED, customerVisible: true, ...data, id: data.id ?? generateUuidV7() };
    const written = row.dedupeKey
      ? await this.ordersRepository.createStatusHistoryOnce(row as typeof row & { dedupeKey: string }, tx)
      : (await this.ordersRepository.createStatusHistory(row, tx), true);
    if (!written || !this.jobs || !this.notifications) return written;
    const isStatusChange = row.eventType === OrderEventType.STATUS_CHANGED;
    if (isStatusChange && row.customerVisible) {
      const status = row.toStatus as OrderStatus;
      await this.jobs.enqueue(JobType.ORDER_NOTIFICATION, `order-notify:${row.orderId}:${status}`,
        { orderId: row.orderId, kind: 'STATUS', status, note: (row.note as string | null | undefined) ?? null }, { maxAttempts: 8 }, tx);
    } else if (lifecycle) {
      const suffix = lifecycle.kind === 'EXPECTED_DELIVERY' ? lifecycle.expectedDeliveryDate : lifecycle.kind === 'DELIVERY_POSTPONED' ? lifecycle.eventId : '';
      await this.jobs.enqueue(JobType.ORDER_NOTIFICATION, `order-notify:${row.orderId}:${lifecycle.kind}${suffix ? `:${suffix}` : ''}`.slice(0, 191),
        { orderId: row.orderId, kind: 'LIFECYCLE', lifecycle } as unknown as Prisma.InputJsonValue, { maxAttempts: 8 }, tx);
    }
    return written;
  }

  /**
   * ORDER_NOTIFICATION outbox job: (re)creates the customer notification. Idempotent through the notification event key: if the
   * fast path already stored it, nothing is sent twice. Uses the strict publisher so a failure is retried.
   */
  async processOrderNotificationJob(job: JobRecord): Promise<void> {
    const payload = job.payload as { orderId: string; kind: 'STATUS' | 'LIFECYCLE'; status?: OrderStatus; note?: string | null; lifecycle?: OrderLifecycleEvent };
    if (!this.notifications) return;
    const order = await this.ordersRepository.getOrderById(payload.orderId);
    if (!order) return;
    const input = payload.kind === 'LIFECYCLE' && payload.lifecycle
      ? buildOrderLifecycleNotification(order, payload.lifecycle)
      : buildOrderStatusNotification(this.notificationSubject(order), payload.status!, payload.note ?? null);
    if (!input) return;
    if (this.notifications.notify) await this.notifications.notify(input);
    else await this.notifications.notifySafely(input);
  }

  /** Administrator operational timeline: order events, carrier status events, webhook deliveries and background jobs. */
  async getOperationalTimeline(orderId: string): Promise<{ orderId: string; orderNumber: string; entries: OperationalTimelineEntry[] }> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order) throw AppError.notFound('Order not found');
    const { shipmentEvents, webhooks, jobs } = await this.ordersRepository.getOperationalRecords(orderId);
    const entries: OperationalTimelineEntry[] = [
      ...buildOperationalTimeline(order.statusHistory),
      ...shipmentEvents.map((e) => ({ kind: 'SHIPMENT_EVENT' as const, type: e.normalizedStatus ?? 'UNKNOWN', occurredAt: e.occurredAt ?? e.createdAt,
        status: e.rawStatus, source: e.source, providerEventId: e.providerEventId, details: { webhookEventId: e.webhookEventId } })),
      ...webhooks.map((w) => ({ kind: 'WEBHOOK' as const, type: `LOGESTECHS_WEBHOOK_${w.status}`, occurredAt: w.receivedAt, status: w.rawStatus,
        source: EventSource.LOGESTECHS, details: { id: w.id, attempts: w.attempts, error: w.error, processedAt: w.processedAt } })),
      ...jobs.map((j) => ({ kind: 'JOB' as const, type: `${j.type}_${j.status}`, occurredAt: j.completedAt ?? j.createdAt, status: j.status,
        source: EventSource.SYSTEM, details: { id: j.id, attempts: j.attempts, maxAttempts: j.maxAttempts, lastError: j.lastError, runAt: j.runAt, result: j.result } })),
    ].sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
    return { orderId, orderNumber: order.orderNumber, entries };
  }

  /** Customer tracking view (owner only): sanitized timeline, carrier tracking and completion state. */
  async getTracking(userId: string, orderId: string) {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    const detail = this.toOrderDetailResponse(order, 'customer');
    return {
      orderId: detail.id, orderNumber: detail.orderNumber, status: detail.status, fulfillmentType: detail.fulfillmentType,
      statusLabel: detail.statusLabel, timeline: detail.timeline, tracking: detail.tracking, expectedDeliveryDate: detail.expectedDeliveryDate,
      completion: detail.completion, canConfirmReceipt: detail.canConfirmReceipt, canCancel: detail.canCancel, pickup: detail.pickup,
    };
  }

  private toPaginatedResponse(
    items: OrderSummary[],
    total: number,
    query: { page: number; limit: number },
  ): PaginatedOrdersResponse {
    return {
      items: items.map((order) => this.toOrderSummaryResponse(order)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private toOrderSummaryResponse(order: OrderSummary): OrderSummaryResponse {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      totalAmount: Number(order.totalAmount),
      currency: order.currency,
      itemCount: order._count.items,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      paymentMethod: order.payments[0]?.method ?? null,
      paymentStatus: order.payments[0]?.status ?? null,
      placedAt: order.placedAt,
      itemPreviews: order.items.map((item) => ({ productName: item.productName, imageUrl: item.imageUrl })),
    };
  }

  /**
   * `audience` decides what operational data is serialized: administrators see integration errors, carrier costs and the
   * operational timeline; customers get the same keys with internal values nulled (backward-compatible shape) and only
   * customer-visible notes.
   */
  private toOrderDetailResponse(order: OrderDetail, audience: 'customer' | 'admin' = 'customer'): OrderDetailResponse {
    const payment = order.payments[0];
    const admin = audience === 'admin';
    const internal = <T>(value: T): T | null => (admin ? value : null);
    const shipment = order.shipment;
    const expectedDeliveryDate = expectedDeliveryDateOf(shipment?.expectedDeliveryKind, shipment?.expectedDeliveryAt);
    const handedOver = !!shipment?.handedOverAt;

    return {
      statusLabel: ORDER_STATUS_LABELS[order.status],
      timeline: buildCustomerTimeline(order.statusHistory),
      ...(admin && { operationalTimeline: buildOperationalTimeline(order.statusHistory) }),
      expectedDeliveryDate,
      tracking: shipment && order.fulfillmentType === FulfillmentType.DELIVERY ? {
        carrier: shipment.provider,
        status: shipment.normalizedStatus ?? null,
        rawStatus: internal(shipment.providerStatus),
        trackingNumber: shipment.barcode ?? null,
        trackingUrl: shipment.trackingUrl,
        expectedDelivery: expectedDeliveryDate ? { date: expectedDeliveryDate, kind: shipment.expectedDeliveryKind } : null,
        expectedDeliveryRaw: internal(shipment.expectedDeliveryRaw),
        handedOverAt: shipment.handedOverAt,
        deliveredAt: shipment.deliveredAt,
        lastEventAt: shipment.lastEventAt,
        exception: internal(shipment.exceptionReason ? { reason: shipment.exceptionReason, at: shipment.exceptionAt } : null),
      } : null,
      completion: {
        state: order.finalizedAt ? 'COMPLETED' : order.status === OrderStatus.DELIVERED && order.autoCompleteDueAt ? 'AWAITING_CONFIRMATION'
          : order.status === OrderStatus.DELIVERED ? 'DELIVERED_LEGACY' : 'NOT_RECEIVED',
        receivedAt: order.receivedAt, receiptConfirmedAt: order.receiptConfirmedAt, autoCompleteDueAt: order.autoCompleteDueAt,
        completedAt: order.finalizedAt, source: order.completionSource,
      },
      canConfirmReceipt: order.fulfillmentType === FulfillmentType.DELIVERY && !order.finalizedAt
        && (order.status === OrderStatus.OUT_FOR_DELIVERY || (order.status === OrderStatus.DELIVERED && !!order.autoCompleteDueAt)),
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      pickup: order.pickup ? toPickupResponse(order.pickup) : null,
      erpApproval: toErpApproval(order),
      erpStatus: order.erpSubmission ? { status: order.erpSubmission.status, attempts: order.erpSubmission.attempts,
        lastError: internal(order.erpSubmission.lastError), acceptedAt: order.erpSubmission.acceptedAt,
        providerStatus: order.erpSubmission.providerStatus, cancelStatus: order.erpSubmission.cancelStatus,
        cancelLastError: internal(order.erpSubmission.cancelLastError) } : null,
      shipment: order.shipment ? { id: order.shipment.id, provider: order.shipment.provider,
        externalId: order.shipment.externalId, barcode: order.shipment.barcode, invoice: order.shipment.invoice,
        trackingUrl: order.shipment.trackingUrl, providerStatus: order.shipment.providerStatus,
        operationStatus: order.shipment.operationStatus, statusSyncedAt: order.shipment.statusSyncedAt,
        providerCreatedAt: order.shipment.providerCreatedAt, createAttempts: order.shipment.createAttempts, lastError: internal(order.shipment.lastError),
        cancelStatus: order.shipment.cancelStatus, cancelledAt: order.shipment.cancelledAt, cancelLastError: internal(order.shipment.cancelLastError),
        // Carrier cost is the store's operational cost, never a customer charge: administrators only.
        cost: admin && order.shipment.cost !== null ? Number(order.shipment.cost) : null,
        cod: order.shipment.cod === null ? null : Number(order.shipment.cod), reference: order.shipment.reference,
        normalizedStatus: order.shipment.normalizedStatus ?? null, handedOverAt: order.shipment.handedOverAt ?? null,
        deliveredAt: order.shipment.deliveredAt ?? null, expectedDeliveryDate,
        exceptionReason: internal(order.shipment.exceptionReason ?? null),
        quote: order.shipment.quoteStatus ? { status: order.shipment.quoteStatus, usable: isQuoteUsable(order.shipment, order.id),
          quotedAt: order.shipment.quotedAt, expiresAt: quoteExpiresAt(order.shipment.quotedAt), currency: order.shipment.quoteCurrency,
          lastError: internal(order.shipment.lastError), configuration: internal(order.shipment.configuration) } : null } : null,
      returnRequest: order.returnRequest ? { id: order.returnRequest.id, status: order.returnRequest.status,
        reasonCode: order.returnRequest.reasonCode, resolution: order.returnRequest.resolution, shippingBearer: order.returnRequest.shippingBearer,
        reason: order.returnRequest.reason, reviewNote: order.returnRequest.reviewNote, createdAt: order.returnRequest.createdAt } : null,
      canRequestRefund: canRequestRefund(order),
      canRequestReturn: order.status === OrderStatus.DELIVERED && !order.returnRequest && order.shipment?.operationStatus === 'SUCCEEDED' &&
        !!(order.shipment.externalId || order.shipment.barcode || order.shipment.invoice),
      currency: order.currency,
      subtotalAmount: Number(order.subtotalAmount),
      discountAmount: Number(order.discountAmount),
      deliveryFee: Number(order.deliveryFee),
      codFee: Number(order.codFee),
      coupon: order.couponCode
        ? {
            code: order.couponCode,
            discountAmount: Number(order.couponRedemption?.discountAmount ?? order.discountAmount),
          }
        : null,
      loyaltyPointsRedeemed: order.loyaltyPointsRedeemed,
      loyaltyDiscountAmount: Number(order.loyaltyDiscountAmount),
      loyaltyPointsEarned: order.loyaltyTransactions.reduce((sum, entry) => sum + entry.pointsDelta, 0),
      totalAmount: Number(order.totalAmount),
      customer: {
        name: order.customerName,
        phone: order.customerPhone,
        email: order.user?.email ?? null,
      },
      notes: order.notes,
      deliveryAddress: order.delivery
        ? {
            recipientName: order.delivery.recipientName,
            recipientPhone: order.delivery.recipientPhone,
            cityName: order.delivery.cityName,
            areaName: order.delivery.areaName,
            street: order.delivery.street,
            building: order.delivery.building,
            floor: order.delivery.floor,
            apartment: order.delivery.apartment,
            landmark: order.delivery.landmark,
            shortAddress: order.delivery.shortAddress,
          }
        : null,
      payment: payment
        ? {
            method: payment.method,
            status: payment.status,
            amount: Number(payment.amount),
            paidAt: payment.paidAt,
          }
        : null,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        brandName: item.brandName,
        sku: item.sku,
        sizeLabel: item.sizeLabel,
        imageUrl: item.imageUrl,
        unitPrice: Number(item.unitPrice),
        quantity: item.quantity,
        lineTotal: Number(item.lineTotal),
        review: item.productReview
          ? { rating: item.productReview.rating, comment: item.productReview.comment, createdAt: item.productReview.createdAt }
          : null,
      })),
      statusHistory: legacyStatusHistory(order.statusHistory),
      placedAt: order.placedAt,
      completedAt: order.completedAt,
      cancelledAt: order.cancelledAt,
      cancelReason: order.cancelReason,
      canCancel: isCancellableStatus(order.status) && !handedOver,
      cancellation:
        order.status === OrderStatus.CANCELLED
          ? {
              reasonCode: order.cancelReasonCode,
              reason: order.cancelReason,
              cancelledAt: order.cancelledAt,
              // true only when money had actually been collected (a PAID payment); COD orders cancelled before delivery: false.
              refundRequired: order.payments[0]?.status === PaymentStatus.PAID,
            }
          : null,
      canReview: REVIEWABLE_ORDER_STATUSES.includes(order.status) && !order.orderReview,
      review: order.orderReview
        ? { rating: order.orderReview.rating, comment: order.orderReview.comment, createdAt: order.orderReview.createdAt }
        : null,
    };
  }
}

/** The logical request of POST /orders in normalized form (defaults applied, absent members left out). */
function hashOrderRequest(input: CreateOrderInput): string {
  return hashRequestPayload({
    fulfillmentType: input.fulfillmentType ?? FulfillmentType.DELIVERY,
    addressId: input.addressId?.toLowerCase(),
    notes: input.notes,
    loyaltyPoints: input.loyaltyPoints ?? 0,
    // undefined = "no expectation", null = "expects no coupon": different requests.
    couponCode: input.couponCode,
  });
}

/** Per-product ratings must cover exactly the products of the order. */
function assertEveryProductRated(
  items: ReadonlyArray<{ productId: string }>,
  orderItemByProduct: ReadonlyMap<string, string>,
): void {
  const issues = items.flatMap((item, index) =>
    orderItemByProduct.has(item.productId)
      ? []
      : [{ location: 'body', path: `items.${index}.productId`, message: 'This product is not part of the order' }],
  );
  const rated = new Set(items.map((item) => item.productId));
  const missing = [...orderItemByProduct.keys()].filter((productId) => !rated.has(productId));
  if (missing.length > 0) {
    issues.push({ location: 'body', path: 'items', message: 'Rate every product in this order' });
  }
  if (issues.length > 0) {
    throw AppError.validation(issues, 'Request validation failed');
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}

function isAdmin(actor: OrderActor): boolean {
  return actor.role === UserRole.ADMIN || actor.role === UserRole.SUPER_ADMIN;
}

/** Human-friendly unique reference, e.g. ORE-20260928-9F3A1C7B. */
/** OrderItem.sku is NOT NULL (64): products without a SKU fall back to their ERP id. */
function snapshotSku(product: { sku: string | null; erpExternalId: string }): string {
  return product.sku ?? product.erpExternalId.slice(0, 64);
}

function generateOrderNumber(now: Date = new Date()): string {
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `ORE-${datePart}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/** Money is computed in integer cents to avoid floating point drift. */
function toCents(amount: { toString(): string } | number): number {
  return Math.round(Number(amount.toString()) * 100);
}

function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

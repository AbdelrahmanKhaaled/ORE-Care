import { AppError } from '../../common/errors/AppError.js';
import { hashRequestPayload, idempotencyKeyConflict, IdempotencyScope } from '../../common/utils/idempotency.js';
import { logger } from '../../common/utils/logger.js';
import { type PayoutCipher, payoutAad, payoutCipherFromEnv, payoutEncryptionUnavailable } from '../../common/utils/payout-crypto.js';
import { normalizeCustomerNote } from '../../common/utils/customer-note.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import {
  NotificationType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundRequestStatus as Status,
  type RefundRequestStatus,
} from '../../generated/prisma/enums.js';
import { type NotificationEventName, notificationEventKey, type NotificationPublisher } from '../notifications/notification-events.js';
import type { NotificationTemplateKey } from '../notifications/notification-templates.js';
import { maskPayoutDestination } from '../returns/returns.policy.js';
import type { RefundOrder, RefundRequestDetail, RefundRequestsRepository } from './refund-requests.repository.js';
import type {
  CreateRefundRequestInput,
  RefundRequestListQuery,
  RefundRequestPayoutInput,
  RefundRequestResultInput,
  RefundRequestReviewInput,
} from './refund-requests.validation.js';

/** Stable `error.details.reason` values of the refund-request 4xx responses. */
export const RefundRequestConflict = {
  ORDER_NOT_RECEIVED: 'REFUND_ORDER_NOT_RECEIVED',
  PAYMENT_NOT_PAID: 'REFUND_PAYMENT_NOT_PAID',
  RETURN_EXISTS: 'REFUND_RETURN_EXISTS',
  NOTHING_LEFT: 'REFUND_NOTHING_LEFT',
  QUANTITY_EXCEEDED: 'REFUND_QUANTITY_EXCEEDED',
  EXCEEDS_PAID: 'REFUND_EXCEEDS_PAID',
  INVALID_STATE: 'REFUND_REQUEST_INVALID_STATE',
  PAYOUT_DETAILS_MISSING: 'REFUND_PAYOUT_DETAILS_MISSING',
  APPROVED_ABOVE_REQUESTED: 'REFUND_APPROVED_ABOVE_REQUESTED',
} as const;

/** Requests that still hold part of the order: only a rejection gives the items and the money back. */
const ACTIVE: RefundRequestStatus[] = [Status.REQUESTED, Status.APPROVED, Status.PROCESSING, Status.REFUNDED, Status.FAILED, Status.UNKNOWN];
const RECEIVED_ORDER: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];

const cents = (value: { toString(): string } | number): number => Math.round(Number(value.toString()) * 100);
const money = (value: number): string => (value / 100).toFixed(2);
const amountOf = (request: { approvedAmount: { toString(): string } | null; requestedAmount: { toString(): string } }): number =>
  cents(request.approvedAmount ?? request.requestedAmount);

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}

export interface RefundEligibility {
  eligible: boolean;
  /** Why not, as a stable code; null when eligible. */
  reason: string | null;
  currency: string;
  paidAmount: number;
  /** Money still claimable: paid minus every active request. */
  refundableAmount: number;
  items: Array<{ orderItemId: string; productName: string; sizeLabel: string | null; imageUrl: string | null; unitPrice: number;
    quantity: number; claimedQuantity: number; availableQuantity: number }>;
}

/** What may still be refunded on an order. Pure: the caller decides whether the data was read under the order's row lock. */
export function computeEligibility(order: RefundOrder, currency = order.currency): RefundEligibility {
  const payment = order.payments[0];
  const claimed = new Map<string, number>();
  let claimedCents = 0;
  for (const request of order.refundRequests) {
    if (!ACTIVE.includes(request.status)) continue;
    claimedCents += amountOf(request);
    for (const line of request.items) claimed.set(line.orderItemId, (claimed.get(line.orderItemId) ?? 0) + line.quantity);
  }
  const paidCents = payment ? cents(payment.amount) : 0;
  const items = order.items.map((item) => ({
    orderItemId: item.id, productName: item.productName, sizeLabel: item.sizeLabel, imageUrl: item.imageUrl, unitPrice: Number(item.unitPrice.toString()),
    quantity: item.quantity, claimedQuantity: claimed.get(item.id) ?? 0, availableQuantity: Math.max(0, item.quantity - (claimed.get(item.id) ?? 0)),
  }));
  let reason: string | null = null;
  if (!RECEIVED_ORDER.includes(order.status)) reason = RefundRequestConflict.ORDER_NOT_RECEIVED;
  else if (!payment) reason = RefundRequestConflict.PAYMENT_NOT_PAID;
  else if (payment.status === PaymentStatus.REFUNDED) reason = RefundRequestConflict.NOTHING_LEFT;
  else if (payment.status !== PaymentStatus.PAID) reason = RefundRequestConflict.PAYMENT_NOT_PAID;
  else if (order.returnRequest && order.returnRequest.status !== 'REJECTED') reason = RefundRequestConflict.RETURN_EXISTS;
  else if (!items.some((item) => item.availableQuantity > 0) || paidCents - claimedCents <= 0) reason = RefundRequestConflict.NOTHING_LEFT;
  return { eligible: reason === null, reason, currency, paidAmount: paidCents / 100, refundableAmount: Math.max(0, paidCents - claimedCents) / 100, items };
}

type CustomerView = ReturnType<RefundRequestsService['toCustomer']>;

export class RefundRequestsService {
  constructor(
    private readonly repository: RefundRequestsRepository,
    private readonly notifications?: NotificationPublisher,
    /** Resolved from PAYOUT_ENCRYPTION_KEYS on every use when not injected, so a missing key fails closed per request. */
    private readonly cipher?: PayoutCipher | null,
  ) {}

  private cipherOrFail(): PayoutCipher {
    const cipher = this.cipher === undefined ? payoutCipherFromEnv() : this.cipher;
    if (!cipher) throw payoutEncryptionUnavailable();
    return cipher;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Views
  // -------------------------------------------------------------------------------------------------------------

  /** Customer view: no reviewer / processor ids, no internal errors, payout destination masked. */
  toCustomer(r: RefundRequestDetail) {
    return {
      id: r.id, orderId: r.orderId, status: r.status, isFullRefund: r.isFullRefund, reasonCode: r.reasonCode, reason: r.reason,
      requestedAmount: Number(r.requestedAmount), approvedAmount: r.approvedAmount === null ? null : Number(r.approvedAmount), currency: r.currency,
      method: r.method, reviewNote: r.reviewNote,
      /** true only once the payout was recorded as completed: APPROVED never means the money is back. */
      moneyReturned: r.status === Status.REFUNDED,
      awaitingPayoutDetails: r.method === PaymentMethod.CASH_ON_DELIVERY && !r.payoutMask && ([Status.REQUESTED, Status.APPROVED, Status.FAILED] as RefundRequestStatus[]).includes(r.status),
      payoutMethod: r.payoutMethod, payoutMask: r.payoutMask,
      items: r.items.map((line) => ({ orderItemId: line.orderItemId, productName: line.orderItem.productName, sizeLabel: line.orderItem.sizeLabel,
        imageUrl: line.orderItem.imageUrl, quantity: line.quantity, unitPrice: Number(line.unitPrice), amount: Number(line.amount) })),
      history: r.history.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, createdAt: h.createdAt })),
      createdAt: r.createdAt, reviewedAt: r.reviewedAt, processedAt: r.status === Status.REFUNDED ? r.processedAt : null,
    };
  }

  toAdmin(r: RefundRequestDetail) {
    return {
      ...this.toCustomer(r),
      userId: r.userId, paymentId: r.paymentId, reviewedBy: r.reviewedBy, processedBy: r.processedBy, attempts: r.attempts, lastError: r.lastError,
      payoutReference: r.payoutReference, processedAt: r.processedAt, updatedAt: r.updatedAt,
      order: { id: r.order.id, orderNumber: r.order.orderNumber, status: r.order.status, fulfillmentType: r.order.fulfillmentType,
        customerName: r.order.customerName, customerPhone: r.order.customerPhone, totalAmount: Number(r.order.totalAmount), currency: r.order.currency },
      history: r.history.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, changedBy: h.changedBy, createdAt: h.createdAt })),
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Customer
  // -------------------------------------------------------------------------------------------------------------

  async listForCustomer(userId: string, orderId: string) {
    const order = await this.ownedOrder(userId, orderId);
    const requests = await this.repository.listForOrder(orderId);
    return { eligibility: computeEligibility(order), requests: requests.map((r) => this.toCustomer(r)) };
  }

  /**
   * Customer refund request for a DELIVERED / PICKED_UP, paid order (delivery or pickup), full or partial. Everything is
   * decided under the order's row lock: owner, status, payment, no live return, unit availability and the amount
   * (computed here from the order's own price snapshots; the client sends only item ids, quantities and a reason).
   */
  async request(userId: string, orderId: string, input: CreateRefundRequestInput, idempotencyKey?: string): Promise<{ request: CustomerView; replayed: boolean }> {
    const idempotency = idempotencyKey
      ? { key: idempotencyKey, requestHash: hashRequestPayload({ orderId, reasonCode: input.reasonCode ?? null, reason: input.reason,
        items: [...input.items].map((i) => ({ id: i.orderItemId.toLowerCase(), q: i.quantity })).sort((a, b) => a.id.localeCompare(b.id)) }) }
      : undefined;
    if (idempotency) {
      const replay = await this.replay(userId, idempotency);
      if (replay) return { request: this.toCustomer(await this.mustGet(replay)), replayed: true };
    }
    await this.ownedOrder(userId, orderId);

    const id = generateUuidV7();
    try {
      await this.repository.runInTransaction(async (tx) => {
        if (idempotency) {
          await this.repository.createIdempotencyRecord({ id: generateUuidV7(), userId, scope: IdempotencyScope.REFUND_REQUESTS_CREATE,
            key: idempotency.key, requestHash: idempotency.requestHash, resourceId: id }, tx);
        }
        await this.repository.lockOrder(orderId, tx);
        const order = await this.repository.getOrder(orderId, tx);
        if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
        const eligibility = computeEligibility(order);
        if (!eligibility.eligible) throw this.notEligible(eligibility);
        const payment = order.payments[0]!;

        const byId = new Map(order.items.map((item) => [item.id, item]));
        const available = new Map(eligibility.items.map((item) => [item.orderItemId, item.availableQuantity]));
        const issues: Array<{ location: string; path: string; message: string }> = [];
        input.items.forEach((line, index) => {
          if (!byId.has(line.orderItemId)) issues.push({ location: 'body', path: `items.${index}.orderItemId`, message: 'This item is not part of the order' });
        });
        if (issues.length) throw AppError.validation(issues, 'Request validation failed');
        for (const line of input.items) {
          if (line.quantity > (available.get(line.orderItemId) ?? 0)) {
            throw AppError.conflict('The requested quantity exceeds what is still refundable for this item', {
              reason: RefundRequestConflict.QUANTITY_EXCEEDED, orderItemId: line.orderItemId, availableQuantity: available.get(line.orderItemId) ?? 0 });
          }
        }

        // Product value actually paid: line prices scaled by the order-level coupon and loyalty discounts. Delivery and COD
        // fees are NOT included (no refund policy defines them; an administrator may approve a higher amount).
        const subtotal = cents(order.subtotalAmount);
        const netProducts = Math.max(0, subtotal - cents(order.discountAmount) - cents(order.loyaltyDiscountAmount));
        const ratio = subtotal > 0 ? netProducts / subtotal : 0;
        const lines = input.items.map((line) => {
          const item = byId.get(line.orderItemId)!;
          return { id: generateUuidV7(), refundRequestId: id, orderItemId: item.id, quantity: line.quantity, unitPrice: item.unitPrice,
            amount: money(Math.round(cents(item.unitPrice) * line.quantity * ratio)) };
        });
        const requestedCents = lines.reduce((sum, line) => sum + cents(line.amount), 0);
        if (requestedCents <= 0) throw AppError.conflict('Nothing was paid for the selected items', { reason: RefundRequestConflict.NOTHING_LEFT });
        if (requestedCents > cents(eligibility.refundableAmount)) {
          throw AppError.conflict('The refund would exceed the amount paid for this order', {
            reason: RefundRequestConflict.EXCEEDS_PAID, refundableAmount: eligibility.refundableAmount });
        }
        const isFull = order.refundRequests.every((r) => !ACTIVE.includes(r.status))
          && order.items.every((item) => input.items.find((line) => line.orderItemId === item.id)?.quantity === item.quantity);

        await this.repository.create({
          id, orderId, userId, status: Status.REQUESTED, reasonCode: input.reasonCode ?? null, reason: input.reason, isFullRefund: isFull,
          requestedAmount: money(requestedCents), currency: order.currency, paymentId: payment.id, method: payment.method,
        }, tx);
        await this.repository.createItems(lines, tx);
        await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: null, toStatus: Status.REQUESTED, note: null, changedBy: userId }, tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const again = idempotency ? await this.replay(userId, idempotency) : null;
        if (again) return { request: this.toCustomer(await this.mustGet(again)), replayed: true };
      }
      throw error;
    }
    const created = await this.mustGet(id);
    await this.notify(created, 'REFUND_REQUEST_RECEIVED');
    return { request: this.toCustomer(created), replayed: false };
  }

  private async replay(userId: string, idempotency: { key: string; requestHash: string }): Promise<string | null> {
    const record = await this.repository.findIdempotencyRecord(userId, IdempotencyScope.REFUND_REQUESTS_CREATE, idempotency.key);
    if (!record) return null;
    if (record.requestHash !== idempotency.requestHash) throw idempotencyKeyConflict('refund request');
    return record.resourceId;
  }

  /** Where a cash-on-delivery refund is paid. Allowed until the payout starts; stored, never echoed back (masked), cleared when refunded. */
  async submitPayoutDetails(userId: string, orderId: string, requestId: string, input: RefundRequestPayoutInput) {
    await this.ownedOrder(userId, orderId);
    const current = await this.mustGet(requestId);
    if (current.orderId !== orderId || current.userId !== userId) throw AppError.notFound('Refund request not found');
    // Encrypted before it reaches the database; plaintext is never stored (fails closed without a key).
    const encrypted = this.cipherOrFail().encrypt(input.destination, payoutAad('refund_requests', requestId));
    const changed = await this.repository.transition(requestId, [Status.REQUESTED, Status.APPROVED, Status.FAILED],
      { payoutMethod: input.payoutMethod, payoutDestination: encrypted, payoutMask: maskPayoutDestination(input.destination) });
    if (!changed) throw this.invalidState((await this.mustGet(requestId)).status, 'payout details');
    return this.toCustomer(await this.mustGet(requestId));
  }

  /**
   * Plaintext destination for an authorized payout operator, only while a payout can still be made. The caller (route) has already
   * written the audit row; the value is never logged. Legacy plaintext rows are returned as stored.
   */
  async revealDestination(id: string): Promise<{ payoutMethod: string | null; destination: string; payoutMask: string | null }> {
    const current = await this.repository.getRaw(id);
    if (!current) throw AppError.notFound('Refund request not found');
    if (![Status.APPROVED, Status.PROCESSING, Status.FAILED, Status.UNKNOWN].includes(current.status as never) || !current.payoutDestination) {
      throw AppError.conflict('There is no payout destination to reveal for this refund request', { reason: RefundRequestConflict.INVALID_STATE, status: current.status });
    }
    const destination = this.cipherOrFail().decrypt(current.payoutDestination, payoutAad('refund_requests', id));
    return { payoutMethod: current.payoutMethod, destination, payoutMask: current.payoutMask };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Administrator
  // -------------------------------------------------------------------------------------------------------------

  async list(query: RefundRequestListQuery) {
    const { items, total } = await this.repository.list(query);
    return { items: items.map((r) => this.toAdmin(r)), pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async getAdmin(id: string) { return this.toAdmin(await this.mustGet(id)); }

  /**
   * REQUESTED -> APPROVED | REJECTED. APPROVED means "accepted": nothing has been paid back (see `moneyReturned`).
   * `changed` is true only for the call that performed the decision; repeating it is a safe no-op.
   */
  async review(actorId: string, id: string, input: RefundRequestReviewInput): Promise<{ result: ReturnType<RefundRequestsService['toAdmin']>; changed: boolean }> {
    const current = await this.mustGet(id);
    if (current.status === input.status) return { result: this.toAdmin(current), changed: false };
    const now = new Date();
    const note = input.note ?? null;
    const changed = await this.repository.runInTransaction(async (tx) => {
      await this.repository.lockOrder(current.orderId, tx);
      const order = await this.repository.getOrder(current.orderId, tx);
      if (!order) throw AppError.notFound('Order not found');
      let approved: string | null = null;
      if (input.status === 'APPROVED') {
        const payment = order.payments[0];
        if (!payment || payment.status !== PaymentStatus.PAID) throw AppError.conflict('The order payment is not in a refundable state', { reason: RefundRequestConflict.PAYMENT_NOT_PAID });
        const others = order.refundRequests.filter((r) => r.id !== id && ACTIVE.includes(r.status)).reduce((sum, r) => sum + amountOf(r), 0);
        const remaining = cents(payment.amount) - others;
        const wanted = input.approvedAmount === undefined ? cents(current.requestedAmount) : Math.round(input.approvedAmount * 100);
        // An approval can lower the amount, never raise it: the customer's server-computed claim is the ceiling.
        if (wanted > cents(current.requestedAmount)) {
          throw AppError.conflict('The approved amount cannot exceed the requested amount', { reason: RefundRequestConflict.APPROVED_ABOVE_REQUESTED, requestedAmount: Number(current.requestedAmount) });
        }
        if (wanted > remaining) throw AppError.conflict('The approved amount would exceed the amount paid for this order', { reason: RefundRequestConflict.EXCEEDS_PAID, refundableAmount: remaining / 100 });
        approved = money(wanted);
      }
      const ok = await this.repository.transition(id, [Status.REQUESTED], {
        status: input.status, reviewedBy: actorId, reviewedAt: now, reviewNote: note, ...(approved !== null && { approvedAmount: approved }) }, tx);
      if (ok) await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: Status.REQUESTED, toStatus: input.status, note, changedBy: actorId }, tx);
      return ok;
    });
    if (!changed) {
      const latest = await this.mustGet(id);
      if (latest.status === input.status) return { result: this.toAdmin(latest), changed: false };
      throw this.invalidState(latest.status, input.status);
    }
    const after = await this.mustGet(id);
    await this.notify(after, input.status === 'APPROVED' ? 'REFUND_REQUEST_APPROVED' : 'REFUND_REQUEST_REJECTED', note);
    if (input.status === 'APPROVED' && after.method === PaymentMethod.CASH_ON_DELIVERY && !after.payoutMask) {
      await this.notify(after, 'REFUND_PAYOUT_DETAILS_NEEDED');
    }
    return { result: this.toAdmin(after), changed: true };
  }

  /** APPROVED | FAILED -> PROCESSING: claims one payout attempt. Only one caller can claim it; UNKNOWN is reconciled, never retried. */
  async startProcessing(actorId: string, id: string, note?: string) {
    const current = await this.mustGet(id);
    if (current.method === PaymentMethod.CASH_ON_DELIVERY && !current.payoutMask) {
      throw AppError.conflict('The customer has not provided payout details yet', { reason: RefundRequestConflict.PAYOUT_DETAILS_MISSING, status: current.status });
    }
    const changed = await this.repository.runInTransaction(async (tx) => {
      const ok = await this.repository.transition(id, [Status.APPROVED, Status.FAILED],
        { status: Status.PROCESSING, attempts: { increment: 1 }, lastError: null, processedBy: actorId }, tx);
      if (ok) await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: current.status, toStatus: Status.PROCESSING, note: note ?? null, changedBy: actorId }, tx);
      return ok;
    });
    if (!changed) throw this.invalidState((await this.mustGet(id)).status, Status.PROCESSING);
    const after = await this.mustGet(id);
    await this.notify(after, 'REFUND_REQUEST_PROCESSING', note ?? null);
    return this.toAdmin(after);
  }

  /**
   * Records how the payout attempt ended: REFUNDED (reference required: evidence), FAILED (retryable) or UNKNOWN (uncertain,
   * resolved later by recording REFUNDED or FAILED once verified). REFUNDED clears the stored destination and moves the order
   * payment to REFUNDED only when the whole paid amount has been paid back.
   */
  async recordResult(actorId: string, id: string, input: RefundRequestResultInput) {
    const current = await this.mustGet(id);
    const from: RefundRequestStatus[] = input.outcome === 'UNKNOWN' ? [Status.PROCESSING] : [Status.PROCESSING, Status.UNKNOWN];
    const to = Status[input.outcome];
    const note = input.note ?? null;
    const now = new Date();
    const changed = await this.repository.runInTransaction(async (tx) => {
      await this.repository.lockOrder(current.orderId, tx);
      const ok = await this.repository.transition(id, from, {
        status: to, processedBy: actorId, processedAt: now, reviewNote: note ?? current.reviewNote,
        lastError: input.outcome === 'REFUNDED' ? null : (input.error ?? null),
        ...(input.outcome === 'REFUNDED' && { payoutReference: input.payoutReference ?? null, payoutDestination: null }) }, tx);
      if (!ok) return false;
      await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: current.status, toStatus: to, note, changedBy: actorId }, tx);
      if (input.outcome === 'REFUNDED' && current.paymentId) {
        const order = await this.repository.getOrder(current.orderId, tx);
        const paid = order?.payments[0] ? cents(order.payments[0].amount) : 0;
        const refunded = (order?.refundRequests ?? []).filter((r) => r.status === Status.REFUNDED || r.id === id).reduce((sum, r) => sum + amountOf(r), 0);
        if (paid > 0 && refunded >= paid) await this.repository.markPaymentRefunded(current.paymentId, tx);
      }
      return true;
    });
    if (!changed) throw this.invalidState((await this.mustGet(id)).status, to);
    const after = await this.mustGet(id);
    await this.notify(after, input.outcome === 'REFUNDED' ? 'REFUND_REQUEST_REFUNDED' : input.outcome === 'FAILED' ? 'REFUND_REQUEST_FAILED' : 'REFUND_REQUEST_UNKNOWN', note);
    return this.toAdmin(after);
  }

  // -------------------------------------------------------------------------------------------------------------

  private notEligible(e: RefundEligibility): AppError {
    const text: Record<string, string> = {
      [RefundRequestConflict.ORDER_NOT_RECEIVED]: 'Only delivered or collected orders can be refunded',
      [RefundRequestConflict.PAYMENT_NOT_PAID]: 'Nothing was paid for this order, so there is nothing to refund',
      [RefundRequestConflict.RETURN_EXISTS]: 'A return request already exists for this order',
      [RefundRequestConflict.NOTHING_LEFT]: 'Every item of this order is already covered by a refund request',
    };
    return AppError.conflict(text[e.reason ?? ''] ?? 'This order cannot be refunded', { reason: e.reason });
  }

  private invalidState(from: RefundRequestStatus, to: string): AppError {
    return AppError.conflict(`A refund request in status ${from} cannot move to ${to}`, { reason: RefundRequestConflict.INVALID_STATE, from, to });
  }

  private async ownedOrder(userId: string, orderId: string): Promise<RefundOrder> {
    const order = await this.repository.getOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    return order;
  }

  private async mustGet(id: string): Promise<RefundRequestDetail> {
    const request = await this.repository.get(id);
    if (!request) throw AppError.notFound('Refund request not found');
    return request;
  }

  /**
   * After commit, once per (event, request[, attempt], customer). `note` is the customer-facing administrator note of the
   * transition; it is the only free text that can reach the customer. Failures are logged and never affect the request.
   */
  private async notify(request: RefundRequestDetail, template: NotificationTemplateKey, note: string | null = null): Promise<void> {
    if (!this.notifications) return;
    const customerNote = normalizeCustomerNote(note);
    // Retried payout steps are new events; the first occurrence of every other event is the only one.
    const attemptScoped = template === 'REFUND_REQUEST_PROCESSING' || template === 'REFUND_REQUEST_FAILED' || template === 'REFUND_REQUEST_UNKNOWN';
    const entityId = attemptScoped ? `${request.id}#${request.attempts}` : request.id;
    const amount = Number((request.approvedAmount ?? request.requestedAmount).toString()).toFixed(2);
    try {
      await this.notifications.notifySafely({
        userId: request.userId, type: NotificationType.ORDER_STATUS, title: template, message: template,
        data: { orderId: request.orderId, orderNumber: request.order.orderNumber, refundRequestId: request.id, event: template, refundStatus: request.status,
          note: customerNote, deepLink: `/orders/${request.orderId}` },
        eventKey: notificationEventKey(template as NotificationEventName, entityId, request.userId),
        template: { key: template, params: { orderNumber: request.order.orderNumber, amount, currency: request.currency, ...(customerNote && { note: customerNote }) } },
      });
    } catch (error) {
      logger.error(`Failed to notify ${template} for refund request ${request.id}`, error);
    }
  }
}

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
import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  evaluateOrder,
  governingAction,
  netUnitCents,
  resolvePolicy,
  type ActionEligibility,
  type PolicyConfig,
} from '../after-sales/after-sales-policy.js';
import { toPolicyOrder } from '../after-sales/after-sales.service.js';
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
  POLICY_INELIGIBLE: 'POLICY_INELIGIBLE',
  POLICY_CONFLICTING_REQUEST: 'POLICY_CONFLICTING_REQUEST',
  MISSING_INFORMATION: 'POLICY_MISSING_INFORMATION',
  INVALID_EVIDENCE: 'INVALID_EVIDENCE',
  REPLACEMENT_UNAVAILABLE: 'REPLACEMENT_UNAVAILABLE',
  DECISION_NOTE_REQUIRED: 'POLICY_DECISION_NOTE_REQUIRED',
  ALREADY_INSPECTED: 'RETURN_ALREADY_INSPECTED',
  NOT_APPLICABLE: 'AFTER_SALES_NOT_APPLICABLE',
} as const;

export type AfterSalesRequestType = 'REFUND' | 'EXCHANGE' | 'CANCELLATION';

export interface AfterSalesSubmitOptions {
  type?: AfterSalesRequestType;
  evidenceIds?: string[];
  /** Per line: the replacement product of an exchange (same product when omitted). */
  replacements?: Map<string, string | null>;
  /** REQUIRE (new after-sales API): missing evidence is MISSING_INFORMATION. FLAG (legacy refund endpoint): flagged for review. */
  evidenceMode?: 'REQUIRE' | 'FLAG';
  policy?: PolicyConfig;
  now?: Date;
}

export interface InspectionInput {
  items: Array<{ orderItemId: string; receivedQuantity: number; inspectionOutcome: 'RESELLABLE' | 'OPENED' | 'DAMAGED' | 'DEFECTIVE' | 'NOT_RECEIVED' }>;
  note?: string;
}

const RECEIVED_TEMPLATES: Record<AfterSalesRequestType, NotificationTemplateKey> = {
  REFUND: 'REFUND_REQUEST_RECEIVED', EXCHANGE: 'EXCHANGE_REQUEST_RECEIVED', CANCELLATION: 'CANCELLATION_REQUEST_RECEIVED',
};
const DECISION_TEMPLATES: Record<AfterSalesRequestType, { APPROVED: NotificationTemplateKey; REJECTED: NotificationTemplateKey }> = {
  REFUND: { APPROVED: 'REFUND_REQUEST_APPROVED', REJECTED: 'REFUND_REQUEST_REJECTED' },
  EXCHANGE: { APPROVED: 'EXCHANGE_REQUEST_APPROVED', REJECTED: 'EXCHANGE_REQUEST_REJECTED' },
  CANCELLATION: { APPROVED: 'CANCELLATION_REQUEST_APPROVED', REJECTED: 'CANCELLATION_REQUEST_REJECTED' },
};
const typeOf = (request: { requestType?: string | null }): AfterSalesRequestType =>
  (request.requestType === 'EXCHANGE' || request.requestType === 'CANCELLATION' ? request.requestType : 'REFUND');

/** Turns a non-eligible policy decision into the API error (localized message, policy rules, stable reason). */
function policyError(decision: ActionEligibility): AppError {
  const details = { rules: decision.rules, reasons: decision.reasons, deadline: decision.deadline, messages: decision.message };
  if (decision.status === 'CONFLICTING_REQUEST') {
    return AppError.conflict(decision.message?.en ?? 'A conflicting request already exists', { reason: RefundRequestConflict.POLICY_CONFLICTING_REQUEST, ...details });
  }
  if (decision.status === 'MISSING_INFORMATION') {
    return AppError.validation([{ location: 'body', path: 'evidenceIds', message: decision.message?.en ?? 'Required information is missing',
      reason: RefundRequestConflict.MISSING_INFORMATION, ...details }], decision.message?.en ?? 'Required information is missing');
  }
  return AppError.conflict(decision.message?.en ?? 'This request is not allowed for this order', { reason: RefundRequestConflict.POLICY_INELIGIBLE, ...details });
}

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
    /** Current after-sales policy (versioned defaults + validated app-setting override). */
    private readonly policyLoader?: () => Promise<PolicyConfig>,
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
      requestType: typeOf(r),
      /** true while an administrator must decide an unresolved or exceptional policy point. */
      underReview: r.reviewRequired && r.status === Status.REQUESTED,
      policyVersion: r.policyVersion,
      policyMessage: (r.policyEvaluation as { decision?: { message?: unknown } } | null)?.decision?.message ?? null,
      returnReceivedAt: r.returnReceivedAt, inspectedAt: r.inspectedAt,
      priceDifference: r.priceDifferenceAmount === null ? null : { amount: Number(r.priceDifferenceAmount), status: r.priceDifferenceStatus,
        /** CUSTOMER_PAYS (>0) / STORE_REFUNDS (<0) / NONE; never charged or refunded automatically. */
        direction: Number(r.priceDifferenceAmount) > 0 ? 'CUSTOMER_PAYS' : Number(r.priceDifferenceAmount) < 0 ? 'STORE_REFUNDS' : 'NONE' },
      lines: r.items.map((line) => ({ orderItemId: line.orderItemId, quantity: line.quantity, receivedQuantity: line.receivedQuantity,
        inspectionOutcome: line.inspectionOutcome, replacement: line.replacementProductId ? { productId: line.replacementProductId,
          productName: line.replacementProductName, unitPrice: line.replacementUnitPrice === null ? null : Number(line.replacementUnitPrice) } : null })),
      evidence: r.evidence.map((e) => ({ id: e.id, mimeType: e.mimeType, sizeBytes: e.sizeBytes, createdAt: e.createdAt })),
    };
  }

  toAdmin(r: RefundRequestDetail) {
    return {
      ...this.toCustomer(r),
      userId: r.userId, paymentId: r.paymentId, reviewedBy: r.reviewedBy, processedBy: r.processedBy, attempts: r.attempts, lastError: r.lastError,
      payoutReference: r.payoutReference, processedAt: r.processedAt, updatedAt: r.updatedAt,
      reviewRequired: r.reviewRequired, reviewReasons: r.reviewReasons, policyEvaluation: r.policyEvaluation, inspectedBy: r.inspectedBy,
      refundDueAt: r.refundDueAt, overrideReason: r.overrideReason, overriddenBy: r.overriddenBy,
      items: r.items.map((line) => ({ orderItemId: line.orderItemId, productName: line.orderItem.productName, sizeLabel: line.orderItem.sizeLabel,
        imageUrl: line.orderItem.imageUrl, quantity: line.quantity, unitPrice: Number(line.unitPrice), amount: Number(line.amount),
        receivedQuantity: line.receivedQuantity, inspectionOutcome: line.inspectionOutcome, restockQuantity: line.restockQuantity,
        replacementProductId: line.replacementProductId, replacementProductName: line.replacementProductName,
        replacementUnitPrice: line.replacementUnitPrice === null ? null : Number(line.replacementUnitPrice) })),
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
   * Customer after-sales request (refund = return for refund, exchange, or delayed-order cancellation for review), full or
   * partial, item level (orderItemId + quantity). Everything is decided under the order's row lock by the centralized policy
   * engine (after-sales-policy.ts), never by client flags: owner, receipt, payment, live conflicts, remaining quantities,
   * evidence, deadlines. Amounts come from the order's own price snapshots (the client sends only ids, quantities, a reason).
   * Outcomes: ELIGIBLE -> REQUESTED; REQUIRES_MANUAL_REVIEW -> REQUESTED with `reviewRequired` (manual-review queue);
   * INELIGIBLE / CONFLICTING_REQUEST -> 409 and nothing is stored; MISSING_INFORMATION -> 422. Never moves money.
   */
  async request(userId: string, orderId: string, input: CreateRefundRequestInput, idempotencyKey?: string,
    options: AfterSalesSubmitOptions = {}): Promise<{ request: CustomerView; replayed: boolean }> {
    const type: AfterSalesRequestType = options.type ?? 'REFUND';
    const evidenceIds = [...new Set((options.evidenceIds ?? []).map((id) => id.toLowerCase()))];
    const idempotency = idempotencyKey
      ? { key: idempotencyKey, requestHash: hashRequestPayload({ orderId, type, reasonCode: input.reasonCode ?? null, reason: input.reason, evidenceIds: [...evidenceIds].sort(),
        items: [...input.items].map((i) => ({ id: i.orderItemId.toLowerCase(), q: i.quantity, r: options.replacements?.get(i.orderItemId) ?? null })).sort((a, b) => a.id.localeCompare(b.id)) }) }
      : undefined;
    if (idempotency) {
      const replay = await this.replay(userId, idempotency);
      if (replay) return { request: this.toCustomer(await this.mustGet(replay)), replayed: true };
    }
    await this.ownedOrder(userId, orderId);
    const policy = options.policy ?? (this.policyLoader ? await this.policyLoader() : resolvePolicy(null));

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

        // Existing refund rules first, so the established error contract (REFUND_* reasons) is unchanged for refund requests.
        if (type === 'REFUND') {
          const legacy = computeEligibility(order);
          if (!legacy.eligible) throw this.notEligible(legacy);
        }
        // ---- policy (server-side revalidation; the same engine as the eligibility endpoint) ----
        const now = options.now ?? new Date();
        const evaluation = evaluateOrder(toPolicyOrder(order), policy, now);
        const governing = governingAction(evaluation, type, input.reasonCode);
        const decision = governing.action;
        if (decision.status === 'INELIGIBLE' || decision.status === 'CONFLICTING_REQUEST' || decision.status === 'MISSING_INFORMATION') {
          throw policyError(decision);
        }
        const reviewReasons = [...(decision.status === 'REQUIRES_MANUAL_REVIEW' ? decision.reasons : [])];
        if (type !== 'CANCELLATION' && !input.reasonCode) reviewReasons.push('REASON_CODE_MISSING');
        if (decision.requiresEvidence && evidenceIds.length === 0) {
          if ((options.evidenceMode ?? 'FLAG') === 'REQUIRE') {
            throw policyError({ ...decision, status: 'MISSING_INFORMATION', reasons: ['EVIDENCE_REQUIRED'],
              message: { en: 'Please attach photos showing the problem.', ar: 'يرجى إرفاق صور توضح المشكلة.' } });
          }
          reviewReasons.push('EVIDENCE_NOT_PROVIDED');
        }

        const payment = order.payments[0] ?? null;
        const byId = new Map(order.items.map((item) => [item.id, item]));
        const available = new Map(evaluation.items.map((item) => [item.orderItemId, item.maxReturnableQuantity]));
        let lines: Array<Record<string, unknown> & { amount: string; quantity: number }>;
        let requestedCents = 0;
        let priceDifferenceCents: number | null = null;

        if (type === 'CANCELLATION') {
          // 4.3 / 5.3: the whole order; a full refund only of money that was actually collected (unpaid COD: nothing).
          lines = order.items.map((item) => ({ id: generateUuidV7(), refundRequestId: id, orderItemId: item.id, quantity: item.quantity,
            unitPrice: item.unitPrice, amount: money(0) }));
          requestedCents = payment?.status === PaymentStatus.PAID ? cents(payment.amount) : 0;
        } else {
          const issues: Array<{ location: string; path: string; message: string }> = [];
          input.items.forEach((line, index) => {
            if (!byId.has(line.orderItemId)) issues.push({ location: 'body', path: `items.${index}.orderItemId`, message: 'This item is not part of the order' });
          });
          if (issues.length) throw AppError.validation(issues, 'Request validation failed');
          for (const line of input.items) {
            if (line.quantity > (available.get(line.orderItemId) ?? 0)) {
              throw AppError.conflict('The requested quantity exceeds what is still eligible for this item', {
                reason: RefundRequestConflict.QUANTITY_EXCEEDED, orderItemId: line.orderItemId, availableQuantity: available.get(line.orderItemId) ?? 0 });
            }
          }
          if (type === 'REFUND') {
            const eligibility = computeEligibility(order);
            if (!eligibility.eligible) throw this.notEligible(eligibility);
            // Product value actually paid: line prices scaled by the order-level coupon and loyalty discounts (VAT included in the
            // stored prices, never added again). Delivery and COD fees are not included (refundability of fees is a pending decision).
            lines = input.items.map((line) => {
              const item = byId.get(line.orderItemId)!;
              return { id: generateUuidV7(), refundRequestId: id, orderItemId: item.id, quantity: line.quantity, unitPrice: item.unitPrice,
                amount: money(Math.round(cents(item.unitPrice) * line.quantity * this.discountRatio(order))) };
            });
            requestedCents = lines.reduce((sum, line) => sum + cents(line.amount), 0);
            if (requestedCents <= 0) throw AppError.conflict('Nothing was paid for the selected items', { reason: RefundRequestConflict.NOTHING_LEFT });
            if (requestedCents > cents(eligibility.refundableAmount)) {
              throw AppError.conflict('The refund would exceed the amount paid for this order', {
                reason: RefundRequestConflict.EXCEEDS_PAID, refundableAmount: eligibility.refundableAmount });
            }
          } else {
            // EXCHANGE: the returned value (paid net value) against the replacement's current price. The difference is shown and
            // recorded for a manual settlement; it is never charged or refunded automatically (no authorized payment workflow).
            let returnedCents = 0; let replacementCents = 0;
            lines = [];
            for (const line of input.items) {
              const item = byId.get(line.orderItemId)!;
              const productId = options.replacements?.get(line.orderItemId) ?? item.productId;
              if (!productId) throw AppError.conflict('The original product no longer exists; choose a replacement product', { reason: RefundRequestConflict.REPLACEMENT_UNAVAILABLE, orderItemId: item.id });
              const product = await this.repository.getReplacementProduct(productId, tx);
              const price = product ? resolveProductPricing(product as never).price : 0;
              const sellable = product?.inventory ? product.inventory.erpAvailable - product.inventory.reservedQuantity : 0;
              if (!product || product.deletedAt || product.status !== 'ACTIVE' || price <= 0 || sellable < line.quantity) {
                throw AppError.conflict('The replacement product is not available in the requested quantity', {
                  reason: RefundRequestConflict.REPLACEMENT_UNAVAILABLE, orderItemId: item.id, productId, available: Math.max(0, sellable) });
              }
              const unitCents = Math.round(price * 100);
              returnedCents += netUnitCents({ subtotalAmount: Number(order.subtotalAmount), discountAmount: Number(order.discountAmount),
                loyaltyDiscountAmount: Number(order.loyaltyDiscountAmount) }, Number(item.unitPrice)) * line.quantity;
              replacementCents += unitCents * line.quantity;
              lines.push({ id: generateUuidV7(), refundRequestId: id, orderItemId: item.id, quantity: line.quantity, unitPrice: item.unitPrice,
                amount: money(0), replacementProductId: product.id, replacementProductName: product.name.slice(0, 200), replacementUnitPrice: money(unitCents) });
            }
            priceDifferenceCents = replacementCents - returnedCents;
          }
        }
        const isFull = type !== 'EXCHANGE' && order.refundRequests.every((r) => !ACTIVE.includes(r.status))
          && order.items.every((item) => lines.find((line) => line.orderItemId === item.id)?.quantity === item.quantity);

        await this.repository.create({
          id, orderId, userId, status: Status.REQUESTED, reasonCode: input.reasonCode ?? null, reason: input.reason, isFullRefund: isFull,
          requestedAmount: money(requestedCents), currency: order.currency, paymentId: payment?.id ?? null, method: payment?.method ?? PaymentMethod.CASH_ON_DELIVERY,
          requestType: type, policyVersion: evaluation.policyVersion, reviewRequired: reviewReasons.length > 0,
          reviewReasons: reviewReasons as unknown as Prisma.InputJsonValue,
          policyEvaluation: { action: governing.key, decision, policyStatus: evaluation.policyStatus, receipt: evaluation.receipt, evaluatedAt: evaluation.evaluatedAt } as unknown as Prisma.InputJsonValue,
          ...(priceDifferenceCents !== null && { priceDifferenceAmount: money(priceDifferenceCents), priceDifferenceStatus: priceDifferenceCents === 0 ? 'NONE' : 'PENDING_MANUAL_SETTLEMENT' }),
        }, tx);
        await this.repository.createItems(lines as unknown as Prisma.RefundRequestItemUncheckedCreateInput[], tx);
        const attached = await this.repository.attachEvidence(evidenceIds, { orderId, userId, refundRequestId: id }, tx);
        if (attached !== evidenceIds.length) {
          throw AppError.validation([{ location: 'body', path: 'evidenceIds', message: 'Evidence must be your own, unused photos of this order', reason: RefundRequestConflict.INVALID_EVIDENCE }]);
        }
        await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: null, toStatus: Status.REQUESTED, note: null, changedBy: userId }, tx);
        await this.repository.createOrderEvent({ orderId, status: order.status, eventType: 'AFTER_SALES_REQUESTED', changedBy: userId, source: 'CUSTOMER',
          actorType: 'CUSTOMER', relatedRequestId: id, dedupeKey: `after-sales:${id}:REQUESTED`, internalNote: `${type} request${reviewReasons.length ? ` (manual review: ${reviewReasons.join(', ')})` : ''}` }, tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const again = idempotency ? await this.replay(userId, idempotency) : null;
        if (again) return { request: this.toCustomer(await this.mustGet(again)), replayed: true };
      }
      throw error;
    }
    const created = await this.mustGet(id);
    await this.notify(created, RECEIVED_TEMPLATES[type]);
    return { request: this.toCustomer(created), replayed: false };
  }

  private discountRatio(order: RefundOrder): number {
    const subtotal = cents(order.subtotalAmount);
    const netProducts = Math.max(0, subtotal - cents(order.discountAmount) - cents(order.loyaltyDiscountAmount));
    return subtotal > 0 ? netProducts / subtotal : 0;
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
    const type = typeOf(current);
    const now = new Date();
    const note = input.note ?? null;
    const changed = await this.repository.runInTransaction(async (tx) => {
      await this.repository.lockOrder(current.orderId, tx);
      const order = await this.repository.getOrder(current.orderId, tx);
      if (!order) throw AppError.notFound('Order not found');
      let approved: string | null = null;
      if (input.status === 'APPROVED' && type !== 'REFUND') {
        // Exchange: no money is refunded by approval. Delay cancellation: the full amount actually collected (none for unpaid COD).
        const payment = order.payments[0];
        approved = money(type === 'CANCELLATION' && payment?.status === PaymentStatus.PAID ? cents(current.requestedAmount) : 0);
      } else if (input.status === 'APPROVED') {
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
        status: input.status, reviewedBy: actorId, reviewedAt: now, reviewNote: note, ...(approved !== null && { approvedAmount: approved }),
        // The manual-review decision is recorded with its author (the route writes the audit row).
        ...(current.reviewRequired && { overrideReason: note, overriddenBy: actorId }) }, tx);
      if (ok) await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: Status.REQUESTED, toStatus: input.status, note, changedBy: actorId }, tx);
      return ok;
    });
    if (!changed) {
      const latest = await this.mustGet(id);
      if (latest.status === input.status) return { result: this.toAdmin(latest), changed: false };
      throw this.invalidState(latest.status, input.status);
    }
    const after = await this.mustGet(id);
    await this.notify(after, DECISION_TEMPLATES[type][input.status], note);
    if (input.status === 'APPROVED' && type !== 'EXCHANGE' && cents(after.approvedAmount ?? 0) > 0
      && after.method === PaymentMethod.CASH_ON_DELIVERY && !after.payoutMask) {
      await this.notify(after, 'REFUND_PAYOUT_DETAILS_NEEDED');
    }
    return { result: this.toAdmin(after), changed: true };
  }

  /** APPROVED | FAILED -> PROCESSING: claims one payout attempt. Only one caller can claim it; UNKNOWN is reconciled, never retried. */
  async startProcessing(actorId: string, id: string, note?: string) {
    const current = await this.mustGet(id);
    if (typeOf(current) === 'EXCHANGE' || cents(current.approvedAmount ?? current.requestedAmount) <= 0) {
      throw AppError.conflict('There is no money to pay out for this request', { reason: RefundRequestConflict.NOT_APPLICABLE, requestType: typeOf(current) });
    }
    // A refund of returned goods is paid only after the goods were received and inspected (policy 1.6). Retries (FAILED) too.
    const inspectionRequired = typeOf(current) === 'REFUND';
    if (current.status !== Status.APPROVED && current.status !== Status.FAILED) throw this.invalidState(current.status, Status.PROCESSING);
    if (inspectionRequired && !current.inspectedAt) {
      throw AppError.conflict('Inspect the returned items before starting the payout', { reason: 'RETURN_NOT_INSPECTED', status: current.status });
    }
    if (current.method === PaymentMethod.CASH_ON_DELIVERY && !current.payoutMask) {
      throw AppError.conflict('The customer has not provided payout details yet', { reason: RefundRequestConflict.PAYOUT_DETAILS_MISSING, status: current.status });
    }
    const changed = await this.repository.runInTransaction(async (tx) => {
      // The guard repeats the inspection requirement atomically (an inspection racing this call cannot be skipped).
      const ok = await this.repository.transition(id, [Status.APPROVED, Status.FAILED],
        { status: Status.PROCESSING, attempts: { increment: 1 }, lastError: null, processedBy: actorId }, tx,
        inspectionRequired ? { inspectedAt: { not: null } } : {});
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

  /**
   * Return receipt and inspection (REFUND / EXCHANGE, APPROVED, once): item-level received quantities and outcomes.
   * Integrity: the submitted lines must be EXACTLY the request's lines (each once; no unknown, omitted or extra line), with
   * quantities within the requested ones and outcomes consistent with them (NOT_RECEIVED <=> 0 units). Under the order row lock
   * the request is re-read and atomically CLAIMED (APPROVED and not yet inspected) before any line is written; a lost claim
   * throws, so the transaction rolls back and the loser writes nothing (one history row, one timeline event, one notification).
   * Money comes from the server's line snapshots (allocated paid amount x received / requested, rounded to cents), never
   * increases the approved amount and never exceeds what remains of the paid amount. Only RESELLABLE units are recorded as
   * restockable; the stock itself belongs to INBUCO (recorded, never moved locally). Nothing received -> 0.00 and manual review.
   */
  async recordInspection(actorId: string, id: string, input: InspectionInput, policy: PolicyConfig = resolvePolicy(null)) {
    const current = await this.mustGet(id);
    this.assertInspectable(current);
    const issues = inspectionIssues(current.items, input);
    if (issues.length) throw AppError.validation(issues, 'Request validation failed');
    const now = new Date();
    const note = input.note ?? null;
    await this.repository.runInTransaction(async (tx) => {
      await this.repository.lockOrder(current.orderId, tx);
      const locked = await this.repository.get(id, tx);
      if (!locked) throw AppError.notFound('Refund request not found');
      this.assertInspectable(locked);
      const lockedIssues = inspectionIssues(locked.items, input);
      if (lockedIssues.length) throw AppError.validation(lockedIssues, 'Request validation failed');
      const type = typeOf(locked);
      const lines = new Map(locked.items.map((line) => [line.orderItemId, line]));
      let receivedValue = 0; let receivedUnits = 0;
      for (const entry of input.items) {
        const line = lines.get(entry.orderItemId)!;
        receivedUnits += entry.receivedQuantity;
        receivedValue += Math.round(cents(line.amount) * entry.receivedQuantity / line.quantity);
      }
      let approvedCents: number | null = null;
      if (type === 'REFUND') {
        const order = await this.repository.getOrder(locked.orderId, tx);
        const paid = order?.payments[0] ? cents(order.payments[0].amount) : 0;
        const others = (order?.refundRequests ?? []).filter((r) => r.id !== id && ACTIVE.includes(r.status)).reduce((sum, r) => sum + amountOf(r), 0);
        approvedCents = Math.max(0, Math.min(cents(locked.approvedAmount ?? locked.requestedAmount), receivedValue, paid - others));
      }
      const reasons = Array.isArray(locked.reviewReasons) ? [...(locked.reviewReasons as string[])] : [];
      if (receivedUnits === 0 && !reasons.includes('NO_UNITS_RECEIVED')) reasons.push('NO_UNITS_RECEIVED');
      // Claim first: exactly one inspection can move "approved, not inspected" to "inspected".
      const claimed = await this.repository.transition(id, [Status.APPROVED], {
        returnReceivedAt: now, inspectedAt: now, inspectedBy: actorId,
        ...(receivedUnits === 0 && { reviewRequired: true, reviewReasons: reasons as unknown as Prisma.InputJsonValue }),
        ...(approvedCents !== null && { refundDueAt: new Date(now.getTime() + policy.refundSlaDays * 86_400_000), approvedAmount: money(approvedCents) }),
      }, tx, { inspectedAt: null });
      if (!claimed) throw AppError.conflict('The returned items of this request were already inspected', { reason: RefundRequestConflict.ALREADY_INSPECTED });
      for (const entry of input.items) {
        const line = lines.get(entry.orderItemId)!;
        await this.repository.updateItem(line.id, { receivedQuantity: entry.receivedQuantity, inspectionOutcome: entry.inspectionOutcome,
          restockQuantity: entry.inspectionOutcome === 'RESELLABLE' ? entry.receivedQuantity : 0 }, tx);
      }
      await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: Status.APPROVED, toStatus: Status.APPROVED, note, changedBy: actorId }, tx);
      await this.repository.createOrderEvent({ orderId: locked.orderId, status: locked.order.status, eventType: 'AFTER_SALES_UPDATED', note, changedBy: actorId,
        source: 'ADMIN', actorType: 'ADMIN', relatedRequestId: id, dedupeKey: `after-sales:${id}:INSPECTED`, internalNote: 'Returned items received and inspected' }, tx);
    });
    const after = await this.mustGet(id);
    await this.notify(after, 'RETURN_ITEMS_INSPECTED', note);
    return this.toAdmin(after);
  }

  private assertInspectable(request: RefundRequestDetail): void {
    if (typeOf(request) === 'CANCELLATION') throw AppError.conflict('A cancellation request has no returned items to inspect', { reason: RefundRequestConflict.NOT_APPLICABLE });
    if (request.inspectedAt) throw AppError.conflict('The returned items of this request were already inspected', { reason: RefundRequestConflict.ALREADY_INSPECTED });
    if (request.status !== Status.APPROVED) throw this.invalidState(request.status, 'INSPECTED');
  }

  /**
   * APPROVED + inspected EXCHANGE -> EXCHANGED (replacement handed over). Refused when nothing was received (manual review),
   * while a price difference is pending settlement (recorded by an administrator, never settled automatically), and when a
   * partial receipt makes a recorded price difference stale. Replacement availability is checked per replacement product with
   * the quantities of every line aggregated. Moves no stock or money. Claimed atomically (one effective completion).
   */
  async completeExchange(actorId: string, id: string, note?: string) {
    const current = await this.mustGet(id);
    if (typeOf(current) !== 'EXCHANGE') throw AppError.conflict('Only exchange requests can be completed as exchanged', { reason: RefundRequestConflict.NOT_APPLICABLE });
    if (!current.inspectedAt) throw AppError.conflict('Inspect the returned items before completing the exchange', { reason: 'RETURN_NOT_INSPECTED' });
    const received = current.items.reduce((sum, line) => sum + (line.receivedQuantity ?? 0), 0);
    if (received === 0) {
      throw AppError.conflict('Nothing was received for this exchange; it needs a manual decision', { reason: 'NOTHING_RECEIVED' });
    }
    if (current.priceDifferenceStatus === 'PENDING_MANUAL_SETTLEMENT') {
      throw AppError.conflict('Record the settlement of the price difference before completing the exchange', { reason: 'PRICE_DIFFERENCE_NOT_SETTLED' });
    }
    const partial = current.items.some((line) => (line.receivedQuantity ?? 0) < line.quantity);
    if (partial && current.priceDifferenceAmount !== null && cents(current.priceDifferenceAmount) !== 0) {
      throw AppError.conflict('Only part of the items was received, so the recorded price difference no longer applies; decide manually', { reason: 'PARTIAL_RECEIPT_NEEDS_REVIEW' });
    }
    const needed = new Map<string, number>();
    for (const line of current.items) {
      if (!line.replacementProductId || (line.receivedQuantity ?? 0) === 0) continue;
      needed.set(line.replacementProductId, (needed.get(line.replacementProductId) ?? 0) + (line.receivedQuantity ?? 0));
    }
    for (const [productId, quantity] of needed) {
      const product = await this.repository.getReplacementProduct(productId);
      const sellable = product?.inventory ? product.inventory.erpAvailable - product.inventory.reservedQuantity : 0;
      if (!product || product.status !== 'ACTIVE' || product.deletedAt || sellable < quantity) {
        throw AppError.conflict('A replacement product is no longer available in the needed quantity', { reason: RefundRequestConflict.REPLACEMENT_UNAVAILABLE, productId, needed: quantity, available: Math.max(0, sellable) });
      }
    }
    await this.repository.runInTransaction(async (tx) => {
      const ok = await this.repository.transition(id, [Status.APPROVED], { status: Status.EXCHANGED, processedBy: actorId, processedAt: new Date(), reviewNote: note ?? current.reviewNote }, tx,
        { inspectedAt: { not: null }, NOT: { priceDifferenceStatus: 'PENDING_MANUAL_SETTLEMENT' } });
      if (!ok) throw this.invalidState((await this.repository.get(id, tx))?.status ?? current.status, Status.EXCHANGED);
      await this.repository.createHistory({ id: generateUuidV7(), refundRequestId: id, fromStatus: Status.APPROVED, toStatus: Status.EXCHANGED, note: note ?? null, changedBy: actorId }, tx);
      await this.repository.createOrderEvent({ orderId: current.orderId, status: current.order.status, eventType: 'AFTER_SALES_UPDATED', note: note ?? null, changedBy: actorId,
        source: 'ADMIN', actorType: 'ADMIN', relatedRequestId: id, dedupeKey: `after-sales:${id}:EXCHANGED`, internalNote: 'Exchange completed' }, tx);
    });
    const after = await this.mustGet(id);
    await this.notify(after, 'EXCHANGE_COMPLETED', note ?? null);
    return this.toAdmin(after);
  }

  /** Records that an exchange price difference was settled outside the system (reference mandatory, audited by the route). */
  async settlePriceDifference(actorId: string, id: string, reference: string) {
    const current = await this.mustGet(id);
    if (current.priceDifferenceStatus !== 'PENDING_MANUAL_SETTLEMENT') {
      throw AppError.conflict('There is no pending price difference on this request', { reason: RefundRequestConflict.NOT_APPLICABLE });
    }
    const ok = await this.repository.transition(id, [current.status], { priceDifferenceStatus: 'SETTLED', payoutReference: reference, processedBy: actorId });
    if (!ok) throw this.invalidState((await this.mustGet(id)).status, 'SETTLED');
    return this.toAdmin(await this.mustGet(id));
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
          requestType: typeOf(request), note: customerNote, deepLink: `/orders/${request.orderId}` },
        eventKey: notificationEventKey(template as NotificationEventName, entityId, request.userId),
        template: { key: template, params: { orderNumber: request.order.orderNumber, amount, currency: request.currency, ...(customerNote && { note: customerNote }) } },
      });
    } catch (error) {
      logger.error(`Failed to notify ${template} for refund request ${request.id}`, error);
    }
  }
}

/** Exact-set validation of an inspection against the request lines (each line once; quantities and outcomes consistent). */
export function inspectionIssues(lines: Array<{ orderItemId: string; quantity: number }>, input: InspectionInput): Array<{ location: string; path: string; message: string }> {
  const byId = new Map(lines.map((line) => [line.orderItemId.toLowerCase(), line]));
  const seen = new Set<string>();
  const issues: Array<{ location: string; path: string; message: string }> = [];
  input.items.forEach((entry, index) => {
    const key = entry.orderItemId.toLowerCase();
    const line = byId.get(key);
    if (seen.has(key)) issues.push({ location: 'body', path: `items.${index}.orderItemId`, message: 'Each line can only be inspected once' });
    else if (!line) issues.push({ location: 'body', path: `items.${index}.orderItemId`, message: 'This item is not part of the request' });
    else if (!Number.isInteger(entry.receivedQuantity) || entry.receivedQuantity < 0 || entry.receivedQuantity > line.quantity) {
      issues.push({ location: 'body', path: `items.${index}.receivedQuantity`, message: 'Received quantity must be between 0 and the requested quantity' });
    } else if (entry.inspectionOutcome === 'NOT_RECEIVED' ? entry.receivedQuantity !== 0 : entry.receivedQuantity === 0) {
      issues.push({ location: 'body', path: `items.${index}.inspectionOutcome`, message: 'NOT_RECEIVED means 0 units; any other outcome needs at least 1 received unit' });
    }
    seen.add(key);
  });
  const missing = [...byId.keys()].filter((key) => !seen.has(key));
  if (missing.length > 0) issues.push({ location: 'body', path: 'items', message: 'Inspect every line of the request exactly once' });
  return issues;
}

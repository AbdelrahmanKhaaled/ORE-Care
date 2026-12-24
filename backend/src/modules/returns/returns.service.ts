import { AppError } from '../../common/errors/AppError.js';
import { hashRequestPayload, idempotencyKeyConflict, IdempotencyScope } from '../../common/utils/idempotency.js';
import { logger } from '../../common/utils/logger.js';
import { type PayoutCipher, payoutAad, payoutCipherFromEnv, payoutEncryptionUnavailable } from '../../common/utils/payout-crypto.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  ReturnReason,
  ReturnRequestStatus,
  ReturnResolution,
} from '../../generated/prisma/enums.js';
import type { PackageIdentifier } from '../integrations/logestechs.client.js';
import { type NotificationEventName, notificationEventKey, type NotificationPublisher } from '../notifications/notification-events.js';
import type { NotificationTemplateKey } from '../notifications/notification-templates.js';
import { NotificationType } from '../../generated/prisma/enums.js';
import { buildPolicyFlags, maskPayoutDestination, shippingBearerFor } from './returns.policy.js';
import type { RefundDetail, ReturnDetail, ReturnsRepository } from './returns.repository.js';
import type {
  CreateRefundInput,
  CreateReturnInput,
  PayoutDetailsInput,
  RefundListQuery,
  RefundResultInput,
  ReturnListQuery,
  ReturnProgressInput,
  ReturnReviewInput,
} from './returns.validation.js';

export interface ReturnShipmentGateway {
  /** Verify delivered-package eligibility and response semantics before making a mutation. */
  validateContract(): void;
  initiate(identifier: PackageIdentifier): Promise<void>;
}

/** Stable `error.details.reason` values of the 409 responses. */
export const ReturnConflict = {
  ALREADY_REQUESTED: 'RETURN_ALREADY_REQUESTED',
  INVALID_TRANSITION: 'RETURN_INVALID_TRANSITION',
  POLICY_CONFIRMATION_REQUIRED: 'RETURN_POLICY_CONFIRMATION_REQUIRED',
  REFUND_NOT_ALLOWED: 'REFUND_NOT_ALLOWED',
  REFUND_ALREADY_EXISTS: 'REFUND_ALREADY_EXISTS',
  REFUND_INVALID_STATE: 'REFUND_INVALID_STATE',
} as const;

const iso = (value: Date | null) => value;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}

/** What the customer sees of a return: no reviewer ids, no policy flags, no shipment internals. */
export function toCustomerReturn(r: ReturnDetail) {
  return {
    id: r.id, orderId: r.orderId, status: r.status, reasonCode: r.reasonCode, resolution: r.resolution, shippingBearer: r.shippingBearer,
    reason: r.reason, reviewNote: r.reviewNote, deliveredAt: iso(r.deliveredAt), returnedAt: iso(r.returnedAt), createdAt: r.createdAt,
    history: r.history.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, createdAt: h.createdAt })),
    refund: r.refund ? toCustomerRefund(r.refund) : null,
  };
}

type RefundRow = Prisma.RefundGetPayload<Record<string, never>>;

/** Customer view of a refund: the destination is only ever shown masked; no provider data, no errors. */
export function toCustomerRefund(f: RefundRow) {
  return {
    id: f.id, status: f.status, amount: Number(f.amount), currency: f.currency, method: f.method,
    payoutMethod: f.payoutMethod, payoutMask: f.payoutMask, awaitingPayoutDetails: f.status === RefundStatus.AWAITING_PAYOUT_DETAILS,
    createdAt: f.createdAt, processedAt: f.processedAt,
  };
}

/** Administrator view of a refund: masked destination only (the full value is never returned by any endpoint). */
export function toAdminRefund(f: RefundRow) {
  return {
    id: f.id, orderId: f.orderId, source: f.source, returnRequestId: f.returnRequestId, paymentId: f.paymentId, method: f.method,
    amount: Number(f.amount), currency: f.currency, status: f.status, reason: f.reason, payoutMethod: f.payoutMethod,
    payoutMask: f.payoutMask, provider: f.provider, providerReference: f.providerReference, payoutReference: f.payoutReference,
    attempts: f.attempts, lastError: f.lastError, requestedBy: f.requestedBy, processedBy: f.processedBy, processedAt: f.processedAt,
    createdAt: f.createdAt, updatedAt: f.updatedAt,
    /** Key a future payment gateway call must send, stable across retries of the same refund. */
    gatewayIdempotencyKey: `refund-${f.id}`,
  };
}

export function toAdminReturn(r: ReturnDetail) {
  const { refund, ...rest } = r;
  return { ...rest, refund: refund ? toAdminRefund(refund) : null };
}

export function toAdminRefundDetail(f: RefundDetail) {
  const { order, returnRequest, ...row } = f;
  return { ...toAdminRefund(row), order, returnRequest };
}

export class ReturnsService {
  constructor(
    private readonly repository: ReturnsRepository,
    private readonly provider: ReturnShipmentGateway,
    private readonly notifications?: NotificationPublisher,
    private readonly cipher?: PayoutCipher | null,
  ) {}

  private cipherOrFail(): PayoutCipher {
    const cipher = this.cipher === undefined ? payoutCipherFromEnv() : this.cipher;
    if (!cipher) throw payoutEncryptionUnavailable();
    return cipher;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------------------------------------------

  /**
   * Customer return request. With an Idempotency-Key (normalized by the caller) the key's record is the first statement
   * of the transaction, so a retry returns the committed request and creates no second request, history or side effect.
   */
  async request(userId: string, orderId: string, input: CreateReturnInput, idempotencyKey?: string): Promise<{ id: string; replayed: boolean }> {
    const idempotency = idempotencyKey
      ? { key: idempotencyKey, requestHash: hashRequestPayload({ orderId, reasonCode: input.reasonCode, resolution: input.resolution, reason: input.reason }) }
      : undefined;
    if (idempotency) {
      const replay = await this.replay(userId, idempotency);
      if (replay) return { id: replay, replayed: true };
    }

    const order = await this.repository.getOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    if (order.returnRequest) {
      throw AppError.conflict('A return request already exists for this order', { reason: ReturnConflict.ALREADY_REQUESTED });
    }
    if (order.status !== 'DELIVERED') throw AppError.conflict('Only delivered orders can be returned');
    // A live post-delivery refund request already claims (part of) the money: a whole-order return would double-refund it.
    if ((order.refundRequests ?? []).length > 0) {
      throw AppError.conflict('A refund request already exists for this order', { reason: 'RETURN_REFUND_REQUEST_EXISTS' });
    }
    const shipment = order.shipment;
    if (!shipment || shipment.operationStatus !== 'SUCCEEDED' || !(shipment.externalId || shipment.barcode || shipment.invoice)) {
      throw AppError.conflict('The original shipment must have a persistent Logestechs package identifier before requesting a return');
    }

    const now = new Date();
    const id = generateUuidV7();
    try {
      await this.repository.runInTransaction(async (tx) => {
        if (idempotency) {
          await this.repository.createIdempotencyRecord(
            { id: generateUuidV7(), userId, scope: IdempotencyScope.RETURNS_CREATE, key: idempotency.key, requestHash: idempotency.requestHash, resourceId: id },
            tx,
          );
        }
        await this.repository.createReturn({
          id, orderId, shipmentId: shipment.id, reason: input.reason, reasonCode: input.reasonCode, resolution: input.resolution,
          shippingBearer: shippingBearerFor(input.reasonCode), deliveredAt: order.completedAt ?? null,
          policyFlags: buildPolicyFlags(input.reasonCode, order.completedAt ?? null, now) as unknown as Prisma.InputJsonValue,
        }, tx);
        await this.repository.createHistory({ id: generateUuidV7(), returnRequestId: id, fromStatus: null, toStatus: ReturnRequestStatus.PENDING, note: 'Return requested', changedBy: userId }, tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const again = idempotency ? await this.replay(userId, idempotency) : null;
        if (again) return { id: again, replayed: true };
        throw AppError.conflict('A return request already exists for this order', { reason: ReturnConflict.ALREADY_REQUESTED });
      }
      throw error;
    }
    return { id, replayed: false };
  }

  private async replay(userId: string, idempotency: { key: string; requestHash: string }): Promise<string | null> {
    const record = await this.repository.findIdempotencyRecord(userId, IdempotencyScope.RETURNS_CREATE, idempotency.key);
    if (!record) return null;
    if (record.requestHash !== idempotency.requestHash) throw idempotencyKeyConflict('return request');
    return record.resourceId;
  }

  async getOwn(userId: string, orderId: string) {
    const order = await this.repository.getOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    const found = await this.repository.getByOrder(orderId);
    if (!found) throw AppError.notFound('No return request exists for this order');
    return toCustomerReturn(found);
  }

  /** Customer view of a return by id, for the response of the request call (ownership already established). */
  async viewForCustomer(id: string) {
    return toCustomerReturn(await this.get(id));
  }

  /**
   * The customer supplies where a cash-on-delivery refund is paid. Only while the refund is waiting for (or has not yet started
   * using) them; the destination is stored, never echoed back (masked), and is cleared when the payout succeeds.
   */
  async submitPayoutDetails(userId: string, orderId: string, input: PayoutDetailsInput) {
    const order = await this.repository.getOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    const refund = await this.repository.getRefundByOrder(orderId);
    if (!refund) throw AppError.notFound('No refund exists for this order');
    const encrypted = this.cipherOrFail().encrypt(input.destination, payoutAad('refunds', refund.id));
    const changed = await this.repository.transitionRefund(
      refund.id, [RefundStatus.AWAITING_PAYOUT_DETAILS, RefundStatus.PENDING],
      { payoutMethod: input.payoutMethod, payoutDestination: encrypted, payoutMask: maskPayoutDestination(input.destination), status: RefundStatus.PENDING },
    );
    if (!changed) {
      throw AppError.conflict('Payout details can no longer be changed for this refund', { reason: ReturnConflict.REFUND_INVALID_STATE, status: (await this.repository.getRefund(refund.id))?.status });
    }
    const latest = (await this.repository.getRefund(refund.id)) as RefundDetail;
    return toCustomerRefund(latest);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Administrator: returns
  // ---------------------------------------------------------------------------------------------------------------

  async list(query: ReturnListQuery) {
    const { items, total } = await this.repository.list(query);
    return { items: items.map(toAdminReturn), pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async getAdmin(id: string) { return toAdminReturn(await this.get(id)); }

  /**
   * `changed` is true only for the call whose conditional update performed the transition; a repeated identical decision
   * (sequential or lost race) is a safe no-op with `changed: false`, so the caller audits exactly one effective decision.
   */
  async review(actorId: string, id: string, input: ReturnReviewInput): Promise<{ result: ReturnType<typeof toAdminReturn>; changed: boolean }> {
    const current = await this.get(id);
    if (current.status === input.status) return { result: toAdminReturn(current), changed: false }; // repeating the same decision is safe and writes nothing
    if (input.status === 'APPROVED' && current.reasonCode === ReturnReason.CHANGE_OF_MIND && input.policyConfirmed !== true) {
      throw AppError.conflict(
        'Confirm that the product is not a personal-hygiene / skin-care product (policy 1.2) with policyConfirmed: true before approving a change-of-mind return',
        { reason: ReturnConflict.POLICY_CONFIRMATION_REQUIRED },
      );
    }
    const now = new Date();
    const changed = await this.repository.runInTransaction(async (tx) => {
      const ok = await this.repository.transition(id, [ReturnRequestStatus.PENDING],
        { status: input.status, reviewedBy: actorId, reviewedAt: now, reviewNote: input.note ?? null }, tx);
      if (ok) await this.repository.createHistory({ id: generateUuidV7(), returnRequestId: id, fromStatus: ReturnRequestStatus.PENDING, toStatus: input.status, note: input.note ?? null, changedBy: actorId }, tx);
      return ok;
    });
    if (!changed) {
      const latest = await this.get(id);
      if (latest.status === input.status) return { result: toAdminReturn(latest), changed: false }; // a concurrent identical decision won
      throw this.invalidTransition(latest.status, input.status);
    }
    await this.notify(current, input.status === 'APPROVED' ? 'RETURN_APPROVED' : 'RETURN_REJECTED');
    return { result: await this.getAdmin(id), changed: true };
  }

  async initiate(actorId: string, id: string) {
    const current = await this.get(id);
    if (current.operationStatus === 'SUCCEEDED') return toAdminReturn(current);
    if (current.status !== 'APPROVED') throw AppError.conflict('Approve the return request before initiating a shipment');
    this.provider.validateContract();
    const identifier = packageIdentifier(current);
    const claim = await this.repository.claimShipment(id);
    if (!claim.count) throw AppError.conflict('Return shipment is in progress or requires reconciliation; it cannot be sent twice');
    try {
      await this.provider.initiate(identifier);
    } catch (error) {
      // No provider idempotency guarantee is documented: an ambiguous outcome must not auto-retry.
      const details = error instanceof AppError ? error.details as { outcome?: string } | undefined : undefined;
      await this.repository.updateReturn(id, { operationStatus: details?.outcome === 'FAILED' ? 'PENDING' : 'UNKNOWN',
        lastError: error instanceof AppError ? error.message.slice(0, 500) : 'Return shipment requires reconciliation' });
      throw error;
    }
    await this.repository.runInTransaction(async (tx) => {
      await this.repository.updateReturn(id, { status: ReturnRequestStatus.RETURN_IN_PROGRESS, operationStatus: 'SUCCEEDED' }, tx);
      await this.repository.createHistory({ id: generateUuidV7(), returnRequestId: id, fromStatus: ReturnRequestStatus.APPROVED, toStatus: ReturnRequestStatus.RETURN_IN_PROGRESS, note: 'Return shipment initiated', changedBy: actorId }, tx);
    });
    return this.getAdmin(id);
  }

  /**
   * Moves an approved return through its lifecycle:
   *  APPROVED -> RETURN_IN_PROGRESS (manual, only while no provider shipment exists or is being created)
   *  RETURN_IN_PROGRESS -> RETURNED (goods received; `restock` is recorded, stock is not touched)
   *  RETURNED -> COMPLETED (replacement resolution) | REFUNDED -> COMPLETED (refund resolution)
   * Each step is a conditional update plus one history row in one transaction; the loser of a race gets a 409.
   */
  async advance(actorId: string, id: string, input: ReturnProgressInput) {
    const current = await this.get(id);
    const { from, extra } = this.plan(current, input);
    const now = new Date();
    const changed = await this.repository.runInTransaction(async (tx) => {
      const ok = await this.repository.transition(id, [from], { status: input.status, ...extra(now) }, tx);
      if (ok) await this.repository.createHistory({ id: generateUuidV7(), returnRequestId: id, fromStatus: from, toStatus: input.status, note: input.note ?? null, changedBy: actorId }, tx);
      return ok;
    });
    if (!changed) throw this.invalidTransition((await this.get(id)).status, input.status);
    if (input.status === 'RETURNED') await this.notify(current, 'RETURN_RECEIVED');
    return this.getAdmin(id);
  }

  private plan(current: ReturnDetail, input: ReturnProgressInput): { from: ReturnRequestStatus; extra: (now: Date) => Prisma.ReturnRequestUncheckedUpdateManyInput } {
    const bad = () => this.invalidTransition(current.status, input.status);
    if (input.status === 'RETURN_IN_PROGRESS') {
      if (current.status !== 'APPROVED' || current.operationStatus !== 'PENDING') throw bad();
      return { from: ReturnRequestStatus.APPROVED, extra: () => ({}) };
    }
    if (input.status === 'RETURNED') {
      if (current.status !== 'RETURN_IN_PROGRESS') throw bad();
      return { from: ReturnRequestStatus.RETURN_IN_PROGRESS, extra: (now) => ({ returnedAt: now, restockRequested: input.restock ?? false }) };
    }
    const from = current.resolution === ReturnResolution.REFUND ? ReturnRequestStatus.REFUNDED : ReturnRequestStatus.RETURNED;
    if (current.status !== from) throw bad();
    return { from, extra: () => ({}) };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Administrator: refunds
  // ---------------------------------------------------------------------------------------------------------------

  /**
   * The refund record exists from the moment the goods are back (RETURNED) and a REFUND resolution was chosen: RETURNED ->
   * REFUND_PENDING and the Refund row are created together. The amount is entered by the administrator because the policy
   * (1.6) defines no calculation beyond "product value and its VAT"; it can never exceed what was paid.
   */
  async createRefund(actorId: string, id: string, input: CreateRefundInput) {
    const current = await this.get(id);
    if (current.resolution !== ReturnResolution.REFUND) {
      throw AppError.conflict('Only returns with a REFUND resolution have a refund', { reason: ReturnConflict.REFUND_NOT_ALLOWED });
    }
    if (current.refund) throw AppError.conflict('A refund already exists for this return', { reason: ReturnConflict.REFUND_ALREADY_EXISTS });
    if (current.status !== ReturnRequestStatus.RETURNED) throw this.invalidTransition(current.status, ReturnRequestStatus.REFUND_PENDING);

    const order = await this.repository.getOrder(current.orderId);
    const payment = order?.payments[0];
    if (!order || !payment || payment.status !== PaymentStatus.PAID) {
      throw AppError.conflict('Nothing was paid for this order, so there is nothing to refund', { reason: ReturnConflict.REFUND_NOT_ALLOWED });
    }
    if (input.amount > Number(payment.amount) + 1e-9) {
      throw AppError.conflict('The refund amount cannot exceed the amount paid', { reason: ReturnConflict.REFUND_NOT_ALLOWED, paidAmount: Number(payment.amount) });
    }
    // Cash on delivery has no payment instrument to pay back to: the customer's IBAN / e-wallet is needed first (policy 1.6).
    const needsPayout = payment.method === PaymentMethod.CASH_ON_DELIVERY;
    const refundId = generateUuidV7();
    try {
      await this.repository.runInTransaction(async (tx) => {
        const ok = await this.repository.transition(id, [ReturnRequestStatus.RETURNED], { status: ReturnRequestStatus.REFUND_PENDING }, tx);
        if (!ok) throw this.invalidTransition((await this.repository.get(id, tx))?.status ?? current.status, ReturnRequestStatus.REFUND_PENDING);
        await this.repository.createRefund({
          id: refundId, orderId: current.orderId, source: 'RETURN', returnRequestId: id, paymentId: payment.id, method: payment.method,
          amount: input.amount.toFixed(2), currency: current.order.currency, status: needsPayout ? RefundStatus.AWAITING_PAYOUT_DETAILS : RefundStatus.PENDING,
          reason: `Return (${current.reasonCode ?? 'unspecified'})${input.note ? `: ${input.note}` : ''}`.slice(0, 255), requestedBy: actorId,
        }, tx);
        await this.repository.createHistory({ id: generateUuidV7(), returnRequestId: id, fromStatus: ReturnRequestStatus.RETURNED, toStatus: ReturnRequestStatus.REFUND_PENDING, note: input.note ?? null, changedBy: actorId }, tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw AppError.conflict('A refund already exists for this order or return', { reason: ReturnConflict.REFUND_ALREADY_EXISTS });
      throw error;
    }
    if (needsPayout) await this.notify(current, 'REFUND_PAYOUT_DETAILS_NEEDED');
    return this.getAdmin(id);
  }

  /** Plaintext destination for an authorized payout operator (audited by the route; never logged). Legacy plaintext is returned as stored. */
  async revealRefundDestination(id: string): Promise<{ payoutMethod: string | null; destination: string; payoutMask: string | null }> {
    const row = await this.repository.getRefundRaw(id);
    if (!row) throw AppError.notFound('Refund not found');
    if (!row.payoutDestination || ![RefundStatus.PENDING, RefundStatus.PROCESSING, RefundStatus.FAILED, RefundStatus.UNKNOWN].includes(row.status as never)) {
      throw AppError.conflict('There is no payout destination to reveal for this refund', { reason: ReturnConflict.REFUND_INVALID_STATE, status: row.status });
    }
    return { payoutMethod: row.payoutMethod, destination: this.cipherOrFail().decrypt(row.payoutDestination, payoutAad('refunds', id)), payoutMask: row.payoutMask };
  }

  async listRefunds(query: RefundListQuery) {
    const { items, total } = await this.repository.listRefunds(query);
    return { items: items.map(toAdminRefundDetail), pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async getRefund(id: string) { return toAdminRefundDetail(await this.refund(id)); }

  /**
   * PENDING -> PROCESSING: claims the refund for one payout attempt (a gateway call or a manual bank transfer). Only one
   * caller can claim it; repeating the call, or calling it on an UNKNOWN refund, never starts a second payout.
   */
  async startRefund(id: string) {
    const refund = await this.refund(id);
    if (refund.method === PaymentMethod.CASH_ON_DELIVERY && !refund.payoutMask) {
      throw AppError.conflict('The customer has not provided payout details yet', { reason: ReturnConflict.REFUND_INVALID_STATE, status: refund.status });
    }
    const ok = await this.repository.transitionRefund(id, [RefundStatus.PENDING], { status: RefundStatus.PROCESSING, attempts: { increment: 1 }, lastError: null });
    if (!ok) throw this.refundConflict((await this.refund(id)).status, RefundStatus.PROCESSING);
    return this.getRefund(id);
  }

  /**
   * Records the outcome of the payout attempt: SUCCEEDED, FAILED, or UNKNOWN (uncertain, to be reconciled, never retried
   * blindly). An UNKNOWN refund is resolved by recording SUCCEEDED or FAILED once the real outcome has been verified.
   * SUCCEEDED, in one transaction: refund SUCCEEDED (destination cleared), return REFUND_PENDING -> REFUNDED with history,
   * payment PAID -> REFUNDED.
   */
  async recordRefundResult(actorId: string, id: string, input: RefundResultInput) {
    const refund = await this.refund(id);
    const from = [RefundStatus.PROCESSING, RefundStatus.UNKNOWN];
    if (input.outcome === 'UNKNOWN') from.pop(); // UNKNOWN cannot be "re-recorded"
    const now = new Date();
    const status = RefundStatus[input.outcome];
    const ok = await this.repository.runInTransaction(async (tx) => {
      const changed = await this.repository.transitionRefund(id, from, {
        status, processedBy: actorId, processedAt: now, lastError: input.outcome === 'SUCCEEDED' ? null : (input.error ?? null),
        ...(input.outcome === 'SUCCEEDED' && { payoutReference: input.payoutReference ?? null, payoutDestination: null }),
      }, tx);
      if (!changed) return false;
      if (input.outcome === 'SUCCEEDED') {
        if (refund.returnRequestId) {
          const moved = await this.repository.transition(refund.returnRequestId, [ReturnRequestStatus.REFUND_PENDING], { status: ReturnRequestStatus.REFUNDED }, tx);
          if (moved) await this.repository.createHistory({ id: generateUuidV7(), returnRequestId: refund.returnRequestId, fromStatus: ReturnRequestStatus.REFUND_PENDING, toStatus: ReturnRequestStatus.REFUNDED, note: 'Refund paid', changedBy: actorId }, tx);
        }
        if (refund.paymentId) await this.repository.markPaymentRefunded(refund.paymentId, tx);
      }
      return true;
    });
    if (!ok) throw this.refundConflict((await this.refund(id)).status, status);
    if (input.outcome === 'SUCCEEDED') await this.notifyRefund(refund, 'REFUND_SUCCEEDED');
    return this.getRefund(id);
  }

  /** FAILED -> PENDING: an explicit decision to try again. UNKNOWN refunds cannot be retried, only reconciled. */
  async retryRefund(id: string) {
    const ok = await this.repository.transitionRefund(id, [RefundStatus.FAILED], { status: RefundStatus.PENDING });
    if (!ok) throw this.refundConflict((await this.refund(id)).status, RefundStatus.PENDING);
    return this.getRefund(id);
  }

  // ---------------------------------------------------------------------------------------------------------------

  private invalidTransition(from: ReturnRequestStatus, to: string): AppError {
    return AppError.conflict(`A return request in status ${from} cannot move to ${to}`, { reason: ReturnConflict.INVALID_TRANSITION, from, to });
  }
  private refundConflict(from: RefundStatus, to: string): AppError {
    return AppError.conflict(`A refund in status ${from} cannot move to ${to}`, { reason: ReturnConflict.REFUND_INVALID_STATE, from, to });
  }

  private async get(id: string): Promise<ReturnDetail> {
    const request = await this.repository.get(id);
    if (!request) throw AppError.notFound('Return request not found');
    return request;
  }
  private async refund(id: string): Promise<RefundDetail> {
    const refund = await this.repository.getRefund(id);
    if (!refund) throw AppError.notFound('Refund not found');
    return refund;
  }

  private async notify(request: ReturnDetail, template: NotificationTemplateKey): Promise<void> {
    await this.publish(request.order.userId, request.order.id, request.order.orderNumber, request.id, template);
  }
  private async notifyRefund(refund: RefundDetail, template: NotificationTemplateKey): Promise<void> {
    await this.publish(refund.order.userId, refund.order.id, refund.order.orderNumber, refund.id, template);
  }
  /** After commit, once per (event, entity, customer); localized by NotificationsService from the template. */
  private async publish(userId: string, orderId: string, orderNumber: string, entityId: string, template: NotificationTemplateKey): Promise<void> {
    if (!this.notifications) return;
    try {
      await this.notifications.notifySafely({
        userId, type: NotificationType.ORDER_STATUS, title: template, message: template,
        data: { orderId, orderNumber, entityId, event: template, deepLink: `/orders/${orderId}` },
        eventKey: notificationEventKey(template as NotificationEventName, entityId, userId),
        template: { key: template, params: { orderNumber } },
      });
    } catch (error) {
      logger.error(`Failed to notify ${template} for ${entityId}`, error);
    }
  }
}

function packageIdentifier(request: ReturnDetail): PackageIdentifier {
  if (request.shipment.externalId) return { id: request.shipment.externalId };
  if (request.shipment.barcode) return { barcode: request.shipment.barcode };
  if (request.shipment.invoice) return { invoice: request.shipment.invoice };
  throw AppError.conflict('The original shipment has no package identifier');
}

import { AppError } from '../../common/errors/AppError.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { orderDetailSelect, type OrderDetail } from '../orders/orders.repository.js';
import type { ErpOrderGateway, ErpSubmissionResult } from './inbuco.client.js';
import {
  buildOrderCreatedPayload,
  COD_FEE_SAR,
  inbucoOrderValuesFromEnv,
  isErpBranchId,
  type InbucoOrderValues,
} from './inbuco.order-payload.js';
import { resolveDeliveryBranchId } from './delivery-branch.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

export interface OrderIntegration {
  confirm(order: OrderDetail): Promise<void>;
  /** The INBUCO branch a delivery order will be confirmed against (see resolveDeliveryBranchId). */
  deliveryBranchId?(order: Pick<OrderDetail, 'shipment'>): Promise<string>;
  ensureShipment(order: OrderDetail): Promise<void>;
  /** Sends order.cancelled for an order INBUCO accepted; resolves only when INBUCO answered PROCESSED (or did earlier). */
  cancel?(orderId: string): Promise<void>;
}

export class OrderIntegrationService implements OrderIntegration {
  constructor(
    private readonly db: PrismaClient,
    private readonly erp: ErpOrderGateway,
    private readonly values: InbucoOrderValues = inbucoOrderValuesFromEnv(),
  ) {}

  /**
   * Validates everything, builds the INBUCO order.created payload from the stored order and claims the ERP submission in
   * ONE transaction: any validation error rolls back without contacting INBUCO. Then submits and records the outcome.
   * Local stock is never touched here; INBUCO stock changes arrive later through Phase 3 stock.updated notifications.
   */
  async confirm(order: OrderDetail): Promise<void> {
    const claimed = await this.db.$transaction(async (tx) => {
      // Serialize configuration, cancellation and confirmation on the same order row.
      const locked = await tx.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'PENDING' } });
      if (!locked.count) throw AppError.conflict('Only PENDING orders can be confirmed', { reason: 'INVALID_ORDER_STATE' });
      const latest = await tx.order.findUnique({ where: { id: order.id }, select: orderDetailSelect });
      if (!latest) throw AppError.notFound('Order not found');

      const current = await tx.erpOrderSubmission.findUnique({ where: { orderId: order.id } });
      if (current?.status === 'SUCCEEDED') return null; // accepted earlier: never resend
      if (current?.status === 'PROCESSING') {
        throw AppError.conflict('ERP submission is already in progress; reconcile a stuck attempt before retrying');
      }

      let branchId: string | null;
      if (latest.fulfillmentType === 'PICKUP') {
        if (!latest.pickup) {
          throw AppError.badRequest('Select an active pickup branch before confirming the order', { reason: 'MISSING_BRANCH' });
        }
        branchId = latest.pickup.branchId;
      } else {
        // No Logestechs quote, shipment reference or carrier destination is required: the customer's shipping fee was
        // fixed from the shipping settings when the order was placed, and the destination (including the SPL short
        // address) is the order's stored delivery snapshot.
        branchId = await resolveDeliveryBranchId(tx, latest.shipment);
      }

      const branch = await tx.branch.findFirst({
        where: { id: branchId },
        select: { id: true, isActive: true, deletedAt: true, erpExternalId: true },
      });
      if (!branch) throw AppError.badRequest('The selected branch does not exist', { reason: 'INVALID_BRANCH' });
      if (!branch.isActive || branch.deletedAt) {
        throw AppError.badRequest('The selected branch is no longer active', { reason: 'INVALID_BRANCH' });
      }
      if (!isErpBranchId(branch.erpExternalId)) {
        throw AppError.badRequest('The selected branch has no INBUCO branch id; pick an INBUCO branch', { reason: 'MISSING_ERP_BRANCH_ID' });
      }

      const submitted = latest.fulfillmentType === 'DELIVERY' ? await this.applyCharges(tx, latest) : latest;
      const payload = buildOrderCreatedPayload(submitted, branch.erpExternalId, this.values);
      const snapshot = payload as unknown as Prisma.InputJsonValue;
      if (current) {
        // Compare-and-swap on the state just read: an administrator's reconciliation (or any other writer) that changed it
        // since must not be overwritten and resent.
        const claim = await tx.erpOrderSubmission.updateMany({
          where: { orderId: order.id, status: current.status },
          data: { status: 'PROCESSING', attempts: { increment: 1 }, lastError: null, providerStatus: null, lastPayload: snapshot },
        });
        if (!claim.count) throw AppError.conflict('The ERP submission changed while it was being claimed; review its state and retry');
      } else {
        await tx.erpOrderSubmission.create({ data: { orderId: order.id, status: 'PROCESSING', attempts: 1, lastPayload: snapshot } });
      }
      return payload;
    });
    if (!claimed) return;

    let result: ErpSubmissionResult;
    try {
      result = await this.erp.submitOrder(claimed);
    } catch (error) {
      const details = error instanceof AppError
        ? (error.details as { outcome?: string; providerStatus?: string | number | null } | undefined)
        : undefined;
      // Conditional on PROCESSING: a late failure must not overwrite an administrator's reconciliation.
      await this.db.erpOrderSubmission.updateMany({
        where: { orderId: order.id, status: 'PROCESSING' },
        data: {
          // Only an explicit rejection is FAILED; timeouts, 5xx and unreadable answers are UNKNOWN (INBUCO may have it).
          status: details?.outcome === 'FAILED' ? 'FAILED' : 'UNKNOWN',
          // An HTTP failure carries the numeric status code; the column is text.
          providerStatus: details?.providerStatus === undefined || details.providerStatus === null ? null : String(details.providerStatus).slice(0, 40),
          lastError: error instanceof AppError ? error.message.slice(0, 500) : 'Unexpected ERP submission failure',
        },
      });
      throw error;
    }
    // Kept outside the order transaction: never resend an accepted order after a local rollback.
    await this.db.erpOrderSubmission.update({
      where: { orderId: order.id },
      data: { status: 'SUCCEEDED', acceptedAt: new Date(), lastError: null, providerStatus: result.providerStatus },
    });
  }

  /**
   * A cash-on-delivery order gets the fixed COD fee, stored separately in `codFee`, written before the ERP payload is
   * built from the stored order so INBUCO, the admin breakdown and the cash to collect agree. Recomputed identically on
   * every attempt.
   *
   * The customer's shipping fee is NOT changed here: it was priced from the shipping settings when the order was placed
   * (after any FREE_DELIVERY coupon) and persisted in `deliveryFee`, and it stays what the customer was shown. The
   * Logestechs quote is the carrier's cost to the store (kept in `shipments.cost`), not a customer charge.
   */
  private async applyCharges(tx: Tx, order: OrderDetail): Promise<OrderDetail> {
    const feeCents = cents(order.deliveryFee);
    const codFeeCents = order.payments[0]?.method === 'CASH_ON_DELIVERY' ? COD_FEE_SAR * 100 : 0;
    const totalCents = cents(order.subtotalAmount) - cents(order.discountAmount) - cents(order.loyaltyDiscountAmount) + feeCents + codFeeCents;
    if (totalCents < 0) throw AppError.conflict('Order total cannot be negative after applying the order fees');
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: 'PENDING' },
      data: { codFee: codFeeCents / 100, totalAmount: totalCents / 100 },
    });
    if (!updated.count) throw AppError.conflict('Only PENDING orders can be confirmed');
    await tx.payment.updateMany({ where: { orderId: order.id, status: 'PENDING' }, data: { amount: totalCents / 100 } });
    const reloaded = await tx.order.findUnique({ where: { id: order.id }, select: orderDetailSelect });
    if (!reloaded) throw AppError.notFound('Order not found');
    return reloaded;
  }

  /**
   * Outgoing order.cancelled. Only for an order whose order.created INBUCO accepted (submission SUCCEEDED).
   * Claimed in a transaction (cancelStatus PROCESSING) so two admins cannot send it twice; once SUCCEEDED it is never
   * resent, so a failed LOCAL cancellation is simply finished on retry. FAILED/UNKNOWN answers may be retried by the
   * admin and resend the same order id.
   */
  async cancel(orderId: string): Promise<void> {
    if (!this.erp.submitCancellation) throw AppError.serviceUnavailable('ERP cancellation is not configured');
    const claimed = await this.db.$transaction(async (tx) => {
      const submission = await tx.erpOrderSubmission.findUnique({ where: { orderId } });
      if (submission?.status !== 'SUCCEEDED') {
        throw AppError.conflict('Only orders accepted by INBUCO are cancelled through INBUCO', { reason: 'ORDER_NOT_SUBMITTED' });
      }
      if (submission.cancelStatus === 'SUCCEEDED') return false; // INBUCO already cancelled it: never resend
      if (submission.cancelStatus === 'PROCESSING') {
        throw AppError.conflict('An INBUCO cancellation is already in progress for this order');
      }
      // Compare-and-swap on the state just read: that read takes no lock, so without the condition every concurrent caller
      // would win the claim and send order.cancelled again. The loser's UPDATE is evaluated against the committed row
      // (InnoDB current read) and matches nothing.
      const claim = await tx.erpOrderSubmission.updateMany({
        where: { orderId, cancelStatus: submission.cancelStatus }, data: { cancelStatus: 'PROCESSING', cancelLastError: null },
      });
      if (!claim.count) throw AppError.conflict('An INBUCO cancellation is already in progress for this order');
      return true;
    });
    if (!claimed) return;
    try {
      await this.erp.submitCancellation(orderId);
    } catch (error) {
      const details = error instanceof AppError ? (error.details as { outcome?: string } | undefined) : undefined;
      await this.db.erpOrderSubmission.updateMany({
        where: { orderId, cancelStatus: 'PROCESSING' },
        data: {
          cancelStatus: details?.outcome === 'FAILED' ? 'FAILED' : 'UNKNOWN',
          cancelLastError: error instanceof AppError ? error.message.slice(0, 500) : 'Unexpected ERP cancellation failure',
        },
      });
      throw error;
    }
    await this.db.erpOrderSubmission.update({
      where: { orderId },
      data: { cancelStatus: 'SUCCEEDED', cancelAcceptedAt: new Date(), cancelLastError: null },
    });
  }

  deliveryBranchId(order: Pick<OrderDetail, 'shipment'>): Promise<string> {
    return resolveDeliveryBranchId(this.db, order.shipment);
  }

  /**
   * Dispatch gate for OUT_FOR_DELIVERY. A Logestechs package is optional: the shipment gateway is no longer a mandatory
   * step of the order flow, so an order without a carrier shipment (or whose creation was explicitly rejected) can be
   * dispatched. Dispatch is refused only while a carrier package may exist but is unresolved (creation in progress or
   * with an unknown outcome: reconcile it first, so the driver never leaves without a package that exists), or when the
   * created package was cancelled at Logestechs.
   */
  ensureShipment(order: OrderDetail): Promise<void> {
    const shipment = order.shipment;
    if (shipment?.cancelStatus === 'SUCCEEDED') {
      throw AppError.conflict('The Logestechs shipment of this order was cancelled', { reason: 'SHIPMENT_CANCELLED' });
    }
    if (shipment?.operationStatus === 'PROCESSING' || shipment?.operationStatus === 'UNKNOWN') {
      throw AppError.conflict(
        'The Logestechs shipment of this order has an unresolved creation outcome; sync or link it on the order page before dispatching',
        { reason: 'SHIPMENT_OUTCOME_UNKNOWN' },
      );
    }
    return Promise.resolve();
  }
}

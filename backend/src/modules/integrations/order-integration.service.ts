import { AppError } from '../../common/errors/AppError.js';
import { isValidShipmentReference, SHIPMENT_REFERENCE_MESSAGE } from '../../common/utils/shipment-reference.js';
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
import { isQuoteUsable, shippingBranchIdOf } from './shipping-quote.service.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

export interface OrderIntegration {
  confirm(order: OrderDetail): Promise<void>;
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
        if (!isQuoteUsable(latest.shipment, latest.id)) {
          throw AppError.badRequest(
            'Delivery confirmation requires a current, successful Logestechs shipping quote for this order. Calculate the shipping cost first.',
            { reason: 'MISSING_SHIPPING_QUOTE' },
          );
        }
        if (!isValidShipmentReference(latest.shipment?.reference)) {
          throw AppError.badRequest(`${SHIPMENT_REFERENCE_MESSAGE}. Enter it and recalculate the shipping cost.`, {
            reason: 'INVALID_SHIPMENT_REFERENCE',
          });
        }
        branchId = shippingBranchIdOf(latest.shipment);
        if (!branchId) {
          throw AppError.badRequest('Select the shipping branch and recalculate the shipping cost', { reason: 'MISSING_BRANCH' });
        }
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
   * The quoted Logestechs cost becomes the order delivery fee (waived by a FREE_DELIVERY coupon), and a cash-on-delivery
   * order gets the fixed COD fee, stored separately in `codFee`. Both are written before the ERP payload is built from
   * the stored order, so INBUCO, the admin breakdown and the cash to collect agree. Recomputed identically on every attempt.
   */
  private async applyCharges(tx: Tx, order: OrderDetail): Promise<OrderDetail> {
    const { couponId } = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { couponId: true } });
    const coupon = couponId ? await tx.coupon.findUnique({ where: { id: couponId }, select: { discountType: true } }) : null;
    const feeCents = coupon?.discountType === 'FREE_DELIVERY' ? 0 : cents(order.shipment!.cost);
    const codFeeCents = order.payments[0]?.method === 'CASH_ON_DELIVERY' ? COD_FEE_SAR * 100 : 0;
    const totalCents = cents(order.subtotalAmount) - cents(order.discountAmount) - cents(order.loyaltyDiscountAmount) + feeCents + codFeeCents;
    if (totalCents < 0) throw AppError.conflict('Order total cannot be negative after applying the shipping cost');
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: 'PENDING' },
      data: { deliveryFee: feeCents / 100, codFee: codFeeCents / 100, totalAmount: totalCents / 100 },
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

  async ensureShipment(order: OrderDetail): Promise<void> {
    const shipment = order.shipment;
    if (shipment?.cancelStatus === 'SUCCEEDED') {
      throw AppError.conflict('The Logestechs shipment of this order was cancelled', { reason: 'SHIPMENT_CANCELLED' });
    }
    if (shipment?.operationStatus === 'SUCCEEDED' && (shipment.externalId || shipment.barcode || shipment.invoice)) return;
    throw AppError.serviceUnavailable('Create the Logestechs shipment (it is created automatically once INBUCO confirms the order) before dispatching the order');
  }
}

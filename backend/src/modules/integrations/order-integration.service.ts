import { AppError } from '../../common/errors/AppError.js';
import type { PrismaClient } from '../../database/prisma.js';
import { orderDetailSelect, type OrderDetail } from '../orders/orders.repository.js';
import type { ErpOrderGateway } from './inbuco.client.js';
import { isQuoteUsable } from './shipping-quote.service.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);

export interface OrderIntegration {
  confirm(order: OrderDetail): Promise<void>;
  ensureShipment(order: OrderDetail): Promise<void>;
}

export class OrderIntegrationService implements OrderIntegration {
  constructor(private readonly db: PrismaClient, private readonly erp: ErpOrderGateway) {}

  async confirm(order: OrderDetail): Promise<void> {
    const claimed = await this.db.$transaction(async (tx) => {
      // Serialize configuration, cancellation and confirmation on the same order row.
      const locked = await tx.order.updateMany({ where: { id: order.id, status: 'PENDING' }, data: { status: 'PENDING' } });
      if (!locked.count) throw AppError.conflict('Only PENDING orders can be confirmed');
      const latest = await tx.order.findUnique({ where: { id: order.id }, select: orderDetailSelect });
      if (!latest) throw AppError.notFound('Order not found');
      if (latest.fulfillmentType === 'PICKUP' && !latest.pickup) {
        throw AppError.badRequest('Select an active pickup branch before confirming the order');
      }
      if (latest.pickup && !await tx.branch.findFirst({ where: { id: latest.pickup.branchId, isActive: true, deletedAt: null } })) {
        throw AppError.badRequest('The selected pickup branch is no longer active');
      }
      let submitted = latest;
      if (latest.fulfillmentType === 'DELIVERY') {
        if (!isQuoteUsable(latest.shipment, latest.id)) {
          throw AppError.badRequest('Delivery confirmation requires a current, successful Logestechs shipping quote for this order. Calculate the shipping cost first.');
        }
        submitted = await this.applyShippingCost(tx, latest);
      }
      const current = await tx.erpOrderSubmission.upsert({ where: { orderId: order.id },
        create: { orderId: order.id }, update: {} });
      if (current.status === 'SUCCEEDED') return null;
      if (current.status === 'PROCESSING') throw AppError.conflict('ERP submission is already in progress; reconcile a stuck attempt before retrying');
      await tx.erpOrderSubmission.update({ where: { orderId: order.id }, data: {
        status: 'PROCESSING', attempts: { increment: 1 }, lastError: null,
      } });
      return submitted;
    });
    if (!claimed) return;
    try {
      await this.erp.submitOrder(claimed);
    } catch (error) {
      const details = error instanceof AppError ? error.details as { outcome?: string } | undefined : undefined;
      await this.db.erpOrderSubmission.update({ where: { orderId: order.id }, data: {
        status: details?.outcome === 'UNKNOWN' ? 'UNKNOWN' : 'FAILED',
        lastError: error instanceof AppError ? error.message.slice(0, 500) : 'Unexpected ERP submission failure',
      } });
      throw error;
    }
    // Kept outside the order transaction: never resend an accepted order after a local rollback.
    await this.db.erpOrderSubmission.update({ where: { orderId: order.id }, data: {
      status: 'SUCCEEDED', acceptedAt: new Date(), lastError: null,
    } });
  }

  /**
   * The quoted Logestechs cost becomes the order delivery fee (waived by a FREE_DELIVERY coupon) before the
   * ERP submission, so ERP, the order breakdown and the cash-on-delivery amount agree. Recomputed on every attempt.
   */
  private async applyShippingCost(tx: Tx, order: OrderDetail): Promise<OrderDetail> {
    const { couponId } = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { couponId: true } });
    const coupon = couponId ? await tx.coupon.findUnique({ where: { id: couponId }, select: { discountType: true } }) : null;
    const feeCents = coupon?.discountType === 'FREE_DELIVERY' ? 0 : cents(order.shipment!.cost);
    const totalCents = cents(order.subtotalAmount) - cents(order.discountAmount) - cents(order.loyaltyDiscountAmount) + feeCents;
    if (totalCents < 0) throw AppError.conflict('Order total cannot be negative after applying the shipping cost');
    const updated = await tx.order.updateMany({ where: { id: order.id, status: 'PENDING' },
      data: { deliveryFee: feeCents / 100, totalAmount: totalCents / 100 } });
    if (!updated.count) throw AppError.conflict('Only PENDING orders can be confirmed');
    await tx.payment.updateMany({ where: { orderId: order.id, status: 'PENDING' }, data: { amount: totalCents / 100 } });
    const reloaded = await tx.order.findUnique({ where: { id: order.id }, select: orderDetailSelect });
    if (!reloaded) throw AppError.notFound('Order not found');
    return reloaded;
  }

  async ensureShipment(order: OrderDetail): Promise<void> {
    if (order.shipment?.operationStatus === 'SUCCEEDED' &&
      (order.shipment.externalId || order.shipment.barcode || order.shipment.invoice)) return;
    throw AppError.serviceUnavailable('Create and persist a verified Logestechs shipment before dispatch; the supplied collection omits its response/identifier contract');
  }
}

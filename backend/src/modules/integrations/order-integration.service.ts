import { AppError } from '../../common/errors/AppError.js';
import type { PrismaClient } from '../../database/prisma.js';
import { orderDetailSelect, type OrderDetail } from '../orders/orders.repository.js';
import type { ErpOrderGateway } from './inbuco.client.js';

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
      if (latest.fulfillmentType === 'DELIVERY' && (!latest.shipment?.quotedAt || latest.shipment.cost === null)) {
        throw AppError.badRequest('Delivery confirmation requires a validated Logestechs shipment configuration and calculated cost');
      }
      const current = await tx.erpOrderSubmission.upsert({ where: { orderId: order.id },
        create: { orderId: order.id }, update: {} });
      if (current.status === 'SUCCEEDED') return null;
      if (current.status === 'PROCESSING') throw AppError.conflict('ERP submission is already in progress; reconcile a stuck attempt before retrying');
      await tx.erpOrderSubmission.update({ where: { orderId: order.id }, data: {
        status: 'PROCESSING', attempts: { increment: 1 }, lastError: null,
      } });
      return latest;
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

  async ensureShipment(order: OrderDetail): Promise<void> {
    if (order.shipment?.operationStatus === 'SUCCEEDED' &&
      (order.shipment.externalId || order.shipment.barcode || order.shipment.invoice)) return;
    throw AppError.serviceUnavailable('Create and persist a verified Logestechs shipment before dispatch; the supplied collection omits its response/identifier contract');
  }
}

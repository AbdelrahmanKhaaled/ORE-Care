import { OrderStatus } from '../../generated/prisma/enums.js';
import type { AuditEntry } from '../audit/audit.context.js';
import type { OrderDetailResponse } from './orders.types.js';

/** Audit event for an admin status change; shared by `/admin/orders` and the legacy `/orders` routes. */
export function orderStatusAuditEntry(
  order: OrderDetailResponse,
  previousStatus: OrderStatus | null,
  note?: string,
  reasonCode?: string,
): AuditEntry {
  return {
    action: order.status === OrderStatus.CANCELLED ? 'ORDER_CANCELLED' : 'ORDER_STATUS_UPDATED',
    module: 'ORDERS',
    entityType: 'Order',
    entityId: order.id,
    oldValue: { status: previousStatus },
    newValue: {
      status: order.status,
      orderNumber: order.orderNumber,
      ...(note && { note }),
      ...(reasonCode && { reasonCode, actorType: 'ADMIN' }),
    },
  };
}

/**
 * Status the order had before its latest transition. The lifecycle never revisits a
 * status, so the history entry that reached the current status is the one just written.
 */
export function previousStatusOf(order: OrderDetailResponse): OrderStatus | null {
  return order.statusHistory.findLast((entry) => entry.toStatus === order.status)?.fromStatus ?? null;
}

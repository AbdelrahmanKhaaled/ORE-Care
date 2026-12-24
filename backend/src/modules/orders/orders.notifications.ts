import { normalizeCustomerNote } from '../../common/utils/customer-note.js';
import { NotificationType, OrderStatus } from '../../generated/prisma/enums.js';
import { type NotificationEventName, notificationEventKey } from '../notifications/notification-events.js';
import {
  type NotificationTemplateKey,
  type NotificationTemplateParams,
  renderNotificationTemplate,
} from '../notifications/notification-templates.js';
import type { CreateNotificationInput } from '../notifications/notifications.types.js';

/** Notified statuses: the idempotency event and the text template (CONFIRMED picks its template from the order). */
const ORDER_NOTIFICATION_EVENTS: Partial<Record<OrderStatus, { event: NotificationEventName; template: NotificationTemplateKey }>> = {
  [OrderStatus.PENDING]: { event: 'ORDER_CREATED', template: 'ORDER_CREATED' },
  [OrderStatus.CONFIRMED]: { event: 'ORDER_CONFIRMED', template: 'ORDER_CONFIRMED_DELIVERY' },
  [OrderStatus.PREPARING]: { event: 'ORDER_PREPARING', template: 'ORDER_PREPARING' },
  [OrderStatus.OUT_FOR_DELIVERY]: { event: 'ORDER_OUT_FOR_DELIVERY', template: 'ORDER_OUT_FOR_DELIVERY' },
  [OrderStatus.DELIVERED]: { event: 'ORDER_DELIVERED', template: 'ORDER_DELIVERED' },
  [OrderStatus.READY_FOR_PICKUP]: { event: 'ORDER_READY_FOR_PICKUP', template: 'ORDER_READY_FOR_PICKUP' },
  [OrderStatus.PICKED_UP]: { event: 'ORDER_PICKED_UP', template: 'ORDER_PICKED_UP' },
  [OrderStatus.CANCELLED]: { event: 'ORDER_CANCELLED', template: 'ORDER_CANCELLED' },
};

export interface OrderNotificationSubject {
  id: string;
  orderNumber: string;
  userId: string;
  pickup?: { branchName: string; branchAddress: string; estimatedReadyAt: Date | null } | null;
  deliveryFee?: { toString(): string } | number;
  totalAmount?: { toString(): string } | number;
  currency?: string;
}

/**
 * Customer notification for an order reaching `status`, or null when the status is not notified. `title` and `message`
 * are the English text; `template` lets NotificationsService render them in the customer's language instead.
 * `note` is the customer-facing administrator note stored with this very transition (never an internal note): it is
 * appended to the body in every channel (stored text, push, realtime) and echoed in `data.note`. Blank means no note.
 */
export function buildOrderStatusNotification(
  order: OrderNotificationSubject,
  status: OrderStatus,
  note?: string | null,
): CreateNotificationInput | null {
  const entry = ORDER_NOTIFICATION_EVENTS[status];
  if (!entry) return null;

  let key = entry.template;
  const params: NotificationTemplateParams = { orderNumber: order.orderNumber };
  const customerNote = normalizeCustomerNote(note);
  if (customerNote) params.note = customerNote;
  if (status === OrderStatus.CONFIRMED) {
    if (order.pickup) {
      key = 'ORDER_CONFIRMED_PICKUP';
      params.branchName = order.pickup.branchName;
      params.branchAddress = order.pickup.branchAddress;
      if (order.pickup.estimatedReadyAt) params.estimatedReadyAt = order.pickup.estimatedReadyAt.toISOString();
    } else {
      params.deliveryFee = Number(order.deliveryFee ?? 0).toFixed(2);
      params.totalAmount = Number(order.totalAmount ?? 0).toFixed(2);
      params.currency = order.currency ?? '';
    }
  }
  const template = { key, params };
  const english = renderNotificationTemplate(template);

  return {
    userId: order.userId,
    type: NotificationType.ORDER_STATUS,
    title: english.title,
    message: english.body.slice(0, 500),
    data: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status,
      ...(customerNote && { note: customerNote }),
      deepLink: `/orders/${order.id}`,
      ...(order.pickup && { pickup: {
        branchName: order.pickup.branchName, branchAddress: order.pickup.branchAddress,
        estimatedReadyAt: order.pickup.estimatedReadyAt?.toISOString() ?? null,
      } }),
    },
    eventKey: notificationEventKey(entry.event, order.id, order.userId),
    template,
  };
}

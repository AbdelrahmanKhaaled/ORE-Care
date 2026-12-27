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
  /** Carrier expected delivery (calendar date YYYY-MM-DD), only when the provider returned one. */
  expectedDeliveryDate?: string | null;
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
  if (status === OrderStatus.PREPARING && order.expectedDeliveryDate) params.expectedDeliveryDate = order.expectedDeliveryDate;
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
      event: entry.event,
      ...(customerNote && { note: customerNote }),
      ...(params.expectedDeliveryDate && { expectedDeliveryDate: params.expectedDeliveryDate }),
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

/** Same-status lifecycle events that also reach the customer (localized, deduplicated per logical event). */
export type OrderLifecycleEvent =
  | { kind: 'EXPECTED_DELIVERY'; expectedDeliveryDate: string }
  | { kind: 'DELIVERY_POSTPONED'; eventId: string }
  | { kind: 'COMPLETED' };

const LIFECYCLE: Record<OrderLifecycleEvent['kind'], { event: NotificationEventName; template: NotificationTemplateKey }> = {
  EXPECTED_DELIVERY: { event: 'ORDER_EXPECTED_DELIVERY', template: 'ORDER_EXPECTED_DELIVERY' },
  DELIVERY_POSTPONED: { event: 'ORDER_DELIVERY_POSTPONED', template: 'ORDER_DELIVERY_POSTPONED' },
  COMPLETED: { event: 'ORDER_COMPLETED', template: 'ORDER_COMPLETED' },
};

/**
 * Notification of a lifecycle event that does not change the order status. Deduplication: one completion per order, one
 * expected-delivery message per (order, date) so a changed date is announced again, one postponement per carrier event.
 */
export function buildOrderLifecycleNotification(
  order: Pick<OrderNotificationSubject, 'id' | 'orderNumber' | 'userId'> & { status: OrderStatus },
  lifecycle: OrderLifecycleEvent,
): CreateNotificationInput {
  const entry = LIFECYCLE[lifecycle.kind];
  const params: NotificationTemplateParams = { orderNumber: order.orderNumber };
  if (lifecycle.kind === 'EXPECTED_DELIVERY') params.expectedDeliveryDate = lifecycle.expectedDeliveryDate;
  const template = { key: entry.template, params };
  const english = renderNotificationTemplate(template);
  const entityId = lifecycle.kind === 'EXPECTED_DELIVERY' ? `${order.id}#${lifecycle.expectedDeliveryDate}`
    : lifecycle.kind === 'DELIVERY_POSTPONED' ? `${order.id}#${lifecycle.eventId}` : order.id;
  return {
    userId: order.userId,
    type: NotificationType.ORDER_STATUS,
    title: english.title,
    message: english.body.slice(0, 500),
    data: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      event: entry.event,
      ...(lifecycle.kind === 'EXPECTED_DELIVERY' && { expectedDeliveryDate: lifecycle.expectedDeliveryDate }),
      deepLink: `/orders/${order.id}`,
    },
    eventKey: notificationEventKey(entry.event, entityId, order.userId),
    template,
  };
}

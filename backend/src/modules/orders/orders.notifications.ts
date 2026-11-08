import { NotificationType, OrderStatus } from '../../generated/prisma/enums.js';
import { type NotificationEventName, notificationEventKey } from '../notifications/notification-events.js';
import type { CreateNotificationInput } from '../notifications/notifications.types.js';

interface OrderNotificationTemplate {
  event: NotificationEventName;
  title: string;
  message: (orderNumber: string) => string;
}

const ORDER_NOTIFICATION_TEMPLATES: Partial<Record<OrderStatus, OrderNotificationTemplate>> = {
  [OrderStatus.READY_FOR_PICKUP]: {
    event: 'ORDER_READY_FOR_PICKUP', title: 'Ready for pickup',
    message: (orderNumber) => `Your order ${orderNumber} is ready for collection at your confirmed branch.`,
  },
  [OrderStatus.PICKED_UP]: {
    event: 'ORDER_PICKED_UP', title: 'Order collected',
    message: (orderNumber) => `Your order ${orderNumber} has been collected. Enjoy!`,
  },
  [OrderStatus.PENDING]: {
    event: 'ORDER_CREATED',
    title: 'Order received',
    message: (orderNumber) => `We have received your order ${orderNumber} and will confirm it shortly.`,
  },
  [OrderStatus.CONFIRMED]: {
    event: 'ORDER_CONFIRMED',
    title: 'Order confirmed',
    message: (orderNumber) => `Your order ${orderNumber} has been confirmed.`,
  },
  [OrderStatus.PREPARING]: {
    event: 'ORDER_PREPARING',
    title: 'Your order is being prepared',
    message: (orderNumber) => `We are preparing your order ${orderNumber}.`,
  },
  [OrderStatus.OUT_FOR_DELIVERY]: {
    event: 'ORDER_OUT_FOR_DELIVERY',
    title: 'Your order is on the way',
    message: (orderNumber) => `Your order ${orderNumber} is out for delivery.`,
  },
  [OrderStatus.DELIVERED]: {
    event: 'ORDER_DELIVERED',
    title: 'Order delivered',
    message: (orderNumber) => `Your order ${orderNumber} has been delivered. Enjoy!`,
  },
  [OrderStatus.CANCELLED]: {
    event: 'ORDER_CANCELLED',
    title: 'Order cancelled',
    message: (orderNumber) => `Your order ${orderNumber} has been cancelled.`,
  },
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

/** Customer notification for an order reaching `status`, or null when the status is not notified. */
export function buildOrderStatusNotification(
  order: OrderNotificationSubject,
  status: OrderStatus,
): CreateNotificationInput | null {
  const template = ORDER_NOTIFICATION_TEMPLATES[status];
  if (!template) return null;

  return {
    userId: order.userId,
    type: NotificationType.ORDER_STATUS,
    title: template.title,
    message: (template.message(order.orderNumber) + (status === OrderStatus.CONFIRMED
      ? order.pickup
        ? ` Collect from ${order.pickup.branchName}, ${order.pickup.branchAddress}.${order.pickup.estimatedReadyAt ? ` Expected ready: ${order.pickup.estimatedReadyAt.toISOString()}.` : ''}`
        : ` Delivery: ${Number(order.deliveryFee ?? 0).toFixed(2)} ${order.currency ?? ''}. Total: ${Number(order.totalAmount ?? 0).toFixed(2)} ${order.currency ?? ''}.`
      : '')).slice(0, 500),
    data: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status,
      deepLink: `/orders/${order.id}`,
      ...(order.pickup && { pickup: {
        branchName: order.pickup.branchName, branchAddress: order.pickup.branchAddress,
        estimatedReadyAt: order.pickup.estimatedReadyAt?.toISOString() ?? null,
      } }),
    },
    eventKey: notificationEventKey(template.event, order.id, order.userId),
  };
}

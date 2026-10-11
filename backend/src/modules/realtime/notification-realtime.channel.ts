import { NotificationType } from '../../generated/prisma/enums.js';
import type { NotificationRealtimeChannel } from '../notifications/notification-realtime.js';
import type { NotificationResponse } from '../notifications/notifications.types.js';
import { RealtimeEvent, type RealtimeGateway } from './realtime.gateway.js';

function stringField(data: NotificationResponse['data'], key: string): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Pushes notifications over Socket.IO. Order status notifications also emit `order:status`
 * so open order screens can refresh without waiting for the user to open the notification.
 */
export class SocketNotificationChannel implements NotificationRealtimeChannel {
  constructor(private readonly gateway: RealtimeGateway) {}

  publishNotification(userId: string, notification: NotificationResponse, unreadCount: number): void {
    this.gateway.emitToUser(userId, RealtimeEvent.NOTIFICATION_NEW, { notification, unreadCount });

    if (notification.type !== NotificationType.ORDER_STATUS) return;
    const orderId = stringField(notification.data, 'orderId');
    const status = stringField(notification.data, 'status');
    if (!orderId || !status) return;
    this.gateway.emitToUser(userId, RealtimeEvent.ORDER_STATUS, {
      orderId,
      orderNumber: stringField(notification.data, 'orderNumber'),
      status,
      notificationId: notification.id,
    });
  }

  publishUnreadCount(userId: string, unreadCount: number): void {
    this.gateway.emitToUser(userId, RealtimeEvent.NOTIFICATION_UNREAD_COUNT, { unreadCount });
  }
}

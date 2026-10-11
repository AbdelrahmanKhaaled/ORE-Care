import type { NotificationResponse } from './notifications.types.js';

/** Live channel to the user's connected devices (Socket.IO in production, absent in tests). */
export interface NotificationRealtimeChannel {
  /** A new notification, with the unread count after it was stored. */
  publishNotification(userId: string, notification: NotificationResponse, unreadCount: number): void;
  /** The unread count changed without a new notification (read on another device). */
  publishUnreadCount(userId: string, unreadCount: number): void;
}

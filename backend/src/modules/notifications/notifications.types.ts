import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationType } from '../../generated/prisma/enums.js';
import type { NotificationTemplateRef } from './notification-templates.js';

/** Input used by other modules to notify a user. */
export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  /** Client payload such as deep-link ids, e.g. `{ orderId }`. */
  data?: Prisma.InputJsonValue;
  /** Idempotency key; a repeated key returns the existing notification instead of creating one. */
  eventKey?: string;
  /**
   * Localized text: when set, `title` and `message` are replaced by this template rendered in the recipient's
   * preferred language (English fallback). `title` and `message` stay required as the English text.
   */
  template?: NotificationTemplateRef;
}

export interface NotificationResponse {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Prisma.JsonValue | null;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface PaginatedNotificationsResponse {
  items: NotificationResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface UnreadCountResponse {
  unreadCount: number;
}

export interface MarkAllReadResponse {
  updatedCount: number;
}

export type DevicePlatformInput = 'android' | 'ios';

export interface DeviceTokenResponse {
  id: string;
  platform: DevicePlatformInput;
  registeredAt: Date;
  lastSeenAt: Date;
}

export interface RemoveDeviceTokenResponse {
  /** false when the token was not registered to the current user (already removed, or another user's token). */
  removed: boolean;
}

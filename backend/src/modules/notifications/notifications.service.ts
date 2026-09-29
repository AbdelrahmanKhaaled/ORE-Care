import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationProvider } from './notification.provider.js';
import type { NotificationRecord, NotificationsRepository } from './notifications.repository.js';
import type {
  CreateNotificationInput,
  MarkAllReadResponse,
  NotificationResponse,
  PaginatedNotificationsResponse,
  UnreadCountResponse,
} from './notifications.types.js';
import { createNotificationSchema, type NotificationListQueryInput } from './notifications.validation.js';

export class NotificationsService {
  constructor(
    private readonly notificationsRepository: NotificationsRepository,
    private readonly providers: NotificationProvider[],
  ) {}

  // ---------------------------------------------------------------------------
  // Internal API (for other modules)
  // ---------------------------------------------------------------------------

  /**
   * Stores an in-app notification, then hands it to every delivery provider.
   * Provider failures are logged and never fail the call: the stored notification
   * remains the source of truth.
   */
  async notify(input: CreateNotificationInput): Promise<NotificationResponse> {
    const parsed = createNotificationSchema.safeParse(input);
    if (!parsed.success) {
      throw AppError.internal('Invalid notification payload', parsed.error.issues);
    }
    const { userId, type, title, message, data } = parsed.data;

    const record = await this.notificationsRepository.createNotification({
      id: generateUuidV7(),
      userId,
      type,
      title,
      body: message,
      ...(data !== undefined && data !== null && { data: data as Prisma.InputJsonValue }),
    });

    await this.dispatch(record);
    return toNotificationResponse(record);
  }

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  async getNotifications(userId: string, query: NotificationListQueryInput): Promise<PaginatedNotificationsResponse> {
    const { items, total } = await this.notificationsRepository.getUserNotifications(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      ...(query.unread !== undefined && { unread: query.unread }),
      ...(query.type !== undefined && { type: query.type }),
    });

    return {
      items: items.map(toNotificationResponse),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getUnreadCount(userId: string): Promise<UnreadCountResponse> {
    return { unreadCount: await this.notificationsRepository.getUnreadCount(userId) };
  }

  /**
   * Marks one of the user's notifications as read (idempotent). Another user's
   * notification is reported as not found.
   */
  async markAsRead(userId: string, notificationId: string): Promise<NotificationResponse> {
    const notification = await this.getOwnedNotification(userId, notificationId);

    if (notification.readAt === null) {
      await this.notificationsRepository.markAsRead(notification.id, userId, new Date());
      return toNotificationResponse(await this.getOwnedNotification(userId, notificationId));
    }

    return toNotificationResponse(notification);
  }

  async markAllAsRead(userId: string): Promise<MarkAllReadResponse> {
    return { updatedCount: await this.notificationsRepository.markAllAsRead(userId, new Date()) };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async getOwnedNotification(userId: string, notificationId: string): Promise<NotificationRecord> {
    const notification = await this.notificationsRepository.getNotificationById(notificationId);
    if (!notification || notification.userId !== userId) {
      throw AppError.notFound('Notification not found');
    }
    return notification;
  }

  private async dispatch(record: NotificationRecord): Promise<void> {
    const outgoing = {
      id: record.id,
      userId: record.userId,
      type: record.type,
      title: record.title,
      message: record.body,
      data: record.data,
    };

    const results = await Promise.allSettled(this.providers.map((provider) => provider.send(outgoing)));
    results.forEach((result, index) => {
      const providerName = this.providers[index]?.name ?? 'unknown';
      if (result.status === 'rejected') {
        logger.warn(`Notification ${record.id} delivery failed via ${providerName}`, result.reason);
      } else if (!result.value.delivered) {
        logger.warn(`Notification ${record.id} was not delivered via ${providerName}`);
      }
    });
  }
}

function toNotificationResponse(record: NotificationRecord): NotificationResponse {
  return {
    id: record.id,
    type: record.type,
    title: record.title,
    message: record.body,
    data: record.data,
    isRead: record.readAt !== null,
    readAt: record.readAt,
    createdAt: record.createdAt,
  };
}

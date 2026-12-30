import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { type AppLanguage, DEFAULT_LANGUAGE, resolveLanguage } from '../../common/utils/language.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { type NotificationGuard, type NotificationPublisher, notificationIdFromEventKey } from './notification-events.js';
import { type NotificationTemplateRef, renderNotificationTemplate } from './notification-templates.js';
import type { NotificationProvider, OutgoingNotification } from './notification.provider.js';
import type { NotificationRealtimeChannel } from './notification-realtime.js';
import type { NotificationRecord, NotificationsRepository } from './notifications.repository.js';
import type {
  CreateNotificationInput,
  MarkAllReadResponse,
  NotificationResponse,
  PaginatedNotificationsResponse,
  UnreadCountResponse,
} from './notifications.types.js';
import { createNotificationSchema, type NotificationListQueryInput } from './notifications.validation.js';

/**
 * Durable push hand-off: enqueues one PUSH_DELIVERY job per stored notification (retried with backoff, dead-lettered after
 * the retry budget) and triggers it at once. When absent, push providers are called directly (best effort).
 */
export interface PushOutbox {
  schedule(notificationId: string): Promise<void>;
}

export class NotificationsService implements NotificationPublisher {
  constructor(
    private readonly notificationsRepository: NotificationsRepository,
    private readonly providers: NotificationProvider[],
    private readonly realtime?: NotificationRealtimeChannel,
    /** Durable push channel; providers listed here are then only the non-push channels. */
    private readonly pushOutbox?: PushOutbox,
    /** Direct push fallback used only if the outbox cannot record the job. */
    private readonly pushFallback?: NotificationProvider,
  ) {}

  // ---------------------------------------------------------------------------
  // Internal API (for other modules)
  // ---------------------------------------------------------------------------

  /**
   * Stores an in-app notification, then hands it to every delivery provider.
   * Provider failures are logged and never fail the call: the stored notification
   * remains the source of truth.
   *
   * `guard` runs in the transaction that stores the notification. When it returns false nothing is stored or sent and the
   * result is null, so a check and the notification it protects cannot be separated by a change in between.
   */
  async notify(input: CreateNotificationInput): Promise<NotificationResponse>;
  async notify(input: CreateNotificationInput, guard: NotificationGuard): Promise<NotificationResponse | null>;
  async notify(input: CreateNotificationInput, guard?: NotificationGuard): Promise<NotificationResponse | null> {
    const parsed = createNotificationSchema.safeParse(input);
    if (!parsed.success) {
      throw AppError.internal('Invalid notification payload', parsed.error.issues);
    }
    const { userId, type, data, eventKey, template } = parsed.data;
    const { title, message } = template
      ? await this.localize(userId, template, { title: parsed.data.title, message: parsed.data.message })
      : parsed.data;

    let record: NotificationRecord;
    try {
      const row = {
        id: eventKey === undefined ? generateUuidV7() : notificationIdFromEventKey(eventKey),
        userId,
        type,
        title,
        body: message,
        ...(data !== undefined && data !== null && { data: data as Prisma.InputJsonValue }),
      };
      const created = guard
        ? await this.notificationsRepository.transaction(async (tx) => ((await guard(tx)) ? this.notificationsRepository.createNotification(row, tx) : null))
        : await this.notificationsRepository.createNotification(row);
      if (!created) return null;
      record = created;
    } catch (error) {
      if (eventKey === undefined || !isUniqueConstraintError(error)) throw error;

      const existing = await this.notificationsRepository.getNotificationById(notificationIdFromEventKey(eventKey));
      if (!existing || existing.userId !== userId) throw error;
      return toNotificationResponse(existing);
    }

    const response = toNotificationResponse(record);
    await this.dispatch(record);
    await this.schedulePush(record);
    await this.publishLive(record.userId, (unreadCount) => this.realtime?.publishNotification(record.userId, response, unreadCount));
    return response;
  }

  /**
   * `notify()` for business events: never throws, so a notification problem can never
   * fail or roll back the operation that triggered it.
   */
  async notifySafely(input: CreateNotificationInput): Promise<void> {
    try {
      await this.notify(input);
    } catch (error) {
      logger.error(`Failed to create notification${input.eventKey ? ` for event ${input.eventKey}` : ''}`, error);
    }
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
      await this.publishUnreadCount(userId);
      return toNotificationResponse(await this.getOwnedNotification(userId, notificationId));
    }

    return toNotificationResponse(notification);
  }

  async markAllAsRead(userId: string): Promise<MarkAllReadResponse> {
    const updatedCount = await this.notificationsRepository.markAllAsRead(userId, new Date());
    if (updatedCount > 0) await this.publishUnreadCount(userId);
    return { updatedCount };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Renders the template in the recipient's preferred language. A missing profile, a null or unsupported value, or a
   * failed lookup all mean English; a rendering problem keeps the English text the producer supplied.
   */
  private async localize(
    userId: string,
    template: NotificationTemplateRef,
    english: { title: string; message: string },
  ): Promise<{ title: string; message: string }> {
    let language: AppLanguage = DEFAULT_LANGUAGE;
    try {
      language = resolveLanguage(await this.notificationsRepository.getPreferredLanguage(userId));
    } catch (error) {
      logger.warn(`Notification language lookup failed for user ${userId}; using ${DEFAULT_LANGUAGE}`, error);
    }
    try {
      const rendered = renderNotificationTemplate(template, language);
      return { title: rendered.title.slice(0, 150), message: rendered.body.slice(0, 500) };
    } catch (error) {
      logger.warn(`Notification template ${template.key} could not be rendered; using the English text`, error);
      return english;
    }
  }

  private async getOwnedNotification(userId: string, notificationId: string): Promise<NotificationRecord> {
    const notification = await this.notificationsRepository.getNotificationById(notificationId);
    if (!notification || notification.userId !== userId) {
      throw AppError.notFound('Notification not found');
    }
    return notification;
  }

  private async publishUnreadCount(userId: string): Promise<void> {
    await this.publishLive(userId, (unreadCount) => this.realtime?.publishUnreadCount(userId, unreadCount));
  }

  /** Live delivery is best effort: the stored notification stays the source of truth. */
  private async publishLive(userId: string, publish: (unreadCount: number) => void): Promise<void> {
    if (!this.realtime) return;
    try {
      publish(await this.notificationsRepository.getUnreadCount(userId));
    } catch (error) {
      logger.warn(`Realtime notification update for user ${userId} failed`, error);
    }
  }

  /** Durable push: a failure to record the job falls back to an immediate best-effort push, never to silence. */
  private async schedulePush(record: NotificationRecord): Promise<void> {
    if (!this.pushOutbox) return;
    try {
      await this.pushOutbox.schedule(record.id);
    } catch (error) {
      logger.warn(`Push job for notification ${record.id} could not be recorded; pushing directly`, error);
      if (this.pushFallback) await this.pushFallback.send(toOutgoing(record)).catch(() => undefined);
    }
  }

  /** Loads a stored notification for the PUSH_DELIVERY job (null when it was deleted with its user). */
  async getOutgoing(notificationId: string): Promise<OutgoingNotification | null> {
    const record = await this.notificationsRepository.getNotificationById(notificationId);
    return record ? toOutgoing(record) : null;
  }

  private async dispatch(record: NotificationRecord): Promise<void> {
    const outgoing = toOutgoing(record);

    const results = await Promise.allSettled(
      this.providers.map(async (provider) => provider.send(outgoing)),
    );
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

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

function toOutgoing(record: NotificationRecord): OutgoingNotification {
  return { id: record.id, userId: record.userId, type: record.type, title: record.title, message: record.body, data: record.data };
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

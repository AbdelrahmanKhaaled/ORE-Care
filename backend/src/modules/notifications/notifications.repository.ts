import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationType } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

export type NotificationsDbClient = PrismaClient | Prisma.TransactionClient;

const notificationSelect = {
  id: true,
  userId: true,
  type: true,
  title: true,
  body: true,
  data: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

export type NotificationRecord = Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>;

export interface NotificationListFilters {
  skip: number;
  take: number;
  unread?: boolean;
  type?: NotificationType;
}

export class NotificationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }

  async createNotification(
    data: {
      id: string;
      userId: string;
      type: NotificationType;
      title: string;
      body: string;
      data?: Prisma.InputJsonValue;
    },
    db: NotificationsDbClient = this.prisma,
  ): Promise<NotificationRecord> {
    return db.notification.create({ data, select: notificationSelect });
  }

  async getUserNotifications(
    userId: string,
    filters: NotificationListFilters,
  ): Promise<{ items: NotificationRecord[]; total: number }> {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(filters.unread === true && { readAt: null }),
      ...(filters.unread === false && { readAt: { not: null } }),
      ...(filters.type !== undefined && { type: filters.type }),
    };

    const [items, total] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: notificationSelect,
      }),
      this.prisma.notification.count({ where }),
    ]);

    return { items, total };
  }

  async getNotificationById(id: string): Promise<NotificationRecord | null> {
    return this.prisma.notification.findUnique({ where: { id }, select: notificationSelect });
  }

  /** Sets `readAt` if the notification belongs to the user and is unread. Returns affected rows. */
  async markAsRead(id: string, userId: string, readAt: Date): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt },
    });
    return result.count;
  }

  async markAllAsRead(userId: string, readAt: Date): Promise<number> {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt },
    });
    return result.count;
  }

  /** The user's stored app language, or null when they have no profile. */
  async getPreferredLanguage(userId: string): Promise<string | null> {
    const profile = await this.prisma.userProfile.findUnique({ where: { userId }, select: { preferredLanguage: true } });
    return profile?.preferredLanguage ?? null;
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }
}

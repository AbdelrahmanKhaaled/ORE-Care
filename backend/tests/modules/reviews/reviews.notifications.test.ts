import { beforeEach, describe, expect, it, vi } from 'vitest';

import { logger } from '@/common/utils/logger.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import type { PrismaClient } from '@/database/prisma.js';
import { ReviewStatus } from '@/generated/prisma/enums.js';
import { notificationIdFromEventKey } from '@/modules/notifications/notification-events.js';
import type { NotificationProvider } from '@/modules/notifications/notification.provider.js';
import { createNotificationsModule } from '@/modules/notifications/notifications.module.js';
import type { ReviewsRepository } from '@/modules/reviews/reviews.repository.js';
import { ReviewsService } from '@/modules/reviews/reviews.service.js';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function createNotificationsDb() {
  const rows: Row[] = [];
  return {
    rows,
    notification: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (rows.some((r) => r.id === data.id)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        const row = { data: null, readAt: null, createdAt: new Date(), ...data };
        rows.push(row);
        return { ...row };
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null),
    },
  };
}

function createReviewsRepository(review: Row) {
  return {
    getReviewById: vi.fn(async (id: string) => (id === review.id ? { ...review } : null)),
    runInTransaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback({})),
    updateReviewStatus: vi.fn(async (_id: string, status: ReviewStatus) => {
      review.status = status;
    }),
    getProductRatingSummary: vi.fn(async () => [{ rating: 4, count: 1 }]),
    updateProductRatingStats: vi.fn(async () => undefined),
  };
}

describe('Review moderation notifications', () => {
  let ownerId: string;
  let review: Row;
  let notificationsDb: ReturnType<typeof createNotificationsDb>;
  let repository: ReturnType<typeof createReviewsRepository>;

  const buildService = (providers?: NotificationProvider[]) => {
    const notifications = createNotificationsModule({
      database: notificationsDb as unknown as PrismaClient,
      ...(providers && { providers }),
    }).service;
    return new ReviewsService(repository as unknown as ReviewsRepository, notifications);
  };

  beforeEach(() => {
    ownerId = generateUuidV7();
    review = {
      id: generateUuidV7(),
      productId: generateUuidV7(),
      userId: ownerId,
      rating: 4,
      comment: 'Lovely texture',
      status: ReviewStatus.PUBLISHED,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    notificationsDb = createNotificationsDb();
    repository = createReviewsRepository(review);
  });

  it('notifies only the review owner when a review is hidden', async () => {
    await buildService().moderateReview(review.id, ReviewStatus.HIDDEN);

    expect(notificationsDb.rows).toHaveLength(1);
    expect(notificationsDb.rows[0]).toMatchObject({
      id: notificationIdFromEventKey(`REVIEW_HIDDEN:${review.id}:${ownerId}`),
      userId: ownerId,
      type: 'SYSTEM',
      title: 'Your review is hidden',
      data: { reviewId: review.id, productId: review.productId, status: 'HIDDEN' },
    });
  });

  it('notifies the review owner when a review is published', async () => {
    review.status = ReviewStatus.HIDDEN;

    await buildService().moderateReview(review.id, ReviewStatus.PUBLISHED);

    expect(notificationsDb.rows).toHaveLength(1);
    expect(notificationsDb.rows[0]).toMatchObject({
      id: notificationIdFromEventKey(`REVIEW_PUBLISHED:${review.id}:${ownerId}`),
      userId: ownerId,
      title: 'Your review is published',
      data: { status: 'PUBLISHED', deepLink: `/products/${review.productId}` },
    });
  });

  it('does not notify when the status does not change', async () => {
    await buildService().moderateReview(review.id, ReviewStatus.PUBLISHED);

    expect(repository.updateReviewStatus).not.toHaveBeenCalled();
    expect(notificationsDb.rows).toHaveLength(0);
  });

  it('does not create duplicates for a repeated moderation event', async () => {
    const service = buildService();

    await service.moderateReview(review.id, ReviewStatus.HIDDEN);
    await service.moderateReview(review.id, ReviewStatus.PUBLISHED);
    await service.moderateReview(review.id, ReviewStatus.HIDDEN);

    expect(notificationsDb.rows.map((r) => r.title)).toEqual(['Your review is hidden', 'Your review is published']);
    expect(notificationsDb.notification.create).toHaveBeenCalledTimes(3);
  });

  it('keeps the moderation when notification storage fails', async () => {
    const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    notificationsDb.notification.create.mockRejectedValueOnce(new Error('db down'));

    await expect(buildService().moderateReview(review.id, ReviewStatus.HIDDEN)).resolves.toBeUndefined();

    expect(review.status).toBe(ReviewStatus.HIDDEN);
    expect(repository.updateProductRatingStats).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining(`REVIEW_HIDDEN:${review.id}`), expect.any(Error));
    errorLog.mockRestore();
  });

  it('keeps the moderation when the delivery provider fails', async () => {
    const provider = { name: 'push', send: vi.fn().mockRejectedValue(new Error('push down')) };

    await buildService([provider]).moderateReview(review.id, ReviewStatus.HIDDEN);

    expect(review.status).toBe(ReviewStatus.HIDDEN);
    expect(provider.send).toHaveBeenCalledTimes(1);
    expect(notificationsDb.rows).toHaveLength(1);
  });

  it('does not expose moderation internals or the owner id', async () => {
    await buildService().moderateReview(review.id, ReviewStatus.HIDDEN);

    const stored = notificationsDb.rows[0] as Row;
    expect(Object.keys(stored.data).sort()).toEqual(['deepLink', 'productId', 'reviewId', 'status']);
    expect(JSON.stringify({ title: stored.title, body: stored.body, data: stored.data })).not.toContain(ownerId);
  });

  it('still moderates without a notifier', async () => {
    const service = new ReviewsService(repository as unknown as ReviewsRepository);

    await service.moderateReview(review.id, ReviewStatus.HIDDEN);

    expect(review.status).toBe(ReviewStatus.HIDDEN);
  });
});

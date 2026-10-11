import { NotificationType, ReviewStatus } from '../../generated/prisma/enums.js';
import { notificationEventKey } from '../notifications/notification-events.js';
import type { CreateNotificationInput } from '../notifications/notifications.types.js';

export interface ReviewNotificationSubject {
  id: string;
  productId: string;
  userId: string;
}

/** Notification for the review owner after moderation; carries no moderator or moderation details. */
export function buildReviewModerationNotification(
  review: ReviewNotificationSubject,
  status: ReviewStatus,
): CreateNotificationInput {
  const published = status === ReviewStatus.PUBLISHED;

  return {
    userId: review.userId,
    type: NotificationType.SYSTEM,
    title: published ? 'Your review is published' : 'Your review is hidden',
    message: published
      ? 'Your product review is now visible to other customers.'
      : 'Your product review is no longer visible to other customers.',
    data: {
      reviewId: review.id,
      productId: review.productId,
      status,
      deepLink: `/products/${review.productId}`,
    },
    eventKey: notificationEventKey(published ? 'REVIEW_PUBLISHED' : 'REVIEW_HIDDEN', review.id, review.userId),
  };
}

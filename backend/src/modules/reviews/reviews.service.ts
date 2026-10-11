import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ProductStatus, type ReviewStatus } from '../../generated/prisma/enums.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import { buildReviewModerationNotification } from './reviews.notifications.js';
import type { OwnReviewRecord, PublicReviewRecord, ReviewRecord, ReviewsRepository } from './reviews.repository.js';
import type {
  OwnReviewResponse,
  PaginatedOwnReviewsResponse,
  PaginatedPublicReviewsResponse,
  PaginationMeta,
  PublicReviewResponse,
  RatingDistribution,
  RatingSummaryResponse,
} from './reviews.types.js';
import type {
  CreateReviewBodyInput,
  OwnReviewsQueryInput,
  ProductReviewsQueryInput,
  UpdateReviewBodyInput,
} from './reviews.validation.js';

const FALLBACK_REVIEWER_NAME = 'ORÈ Customer';

export class ReviewsService {
  constructor(
    private readonly reviewsRepository: ReviewsRepository,
    private readonly notifications?: NotificationPublisher,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  /**
   * Creates a review for a product the user received in a DELIVERED order.
   * One review per user and product.
   */
  async createReview(userId: string, productId: string, input: CreateReviewBodyInput): Promise<OwnReviewResponse> {
    await this.assertPublicProduct(productId);

    const existing = await this.reviewsRepository.getExistingUserReview(userId, productId);
    if (existing) {
      throw AppError.conflict('You have already reviewed this product');
    }

    const purchase = await this.reviewsRepository.checkDeliveredPurchase(userId, productId);
    if (!purchase) {
      throw AppError.forbidden('You can only review products from your delivered orders');
    }

    const reviewId = generateUuidV7();
    try {
      await this.reviewsRepository.runInTransaction(async (tx) => {
        await this.reviewsRepository.createReview(
          {
            id: reviewId,
            productId,
            userId,
            orderItemId: purchase.id,
            rating: input.rating,
            comment: input.comment ?? null,
          },
          tx,
        );
        await this.refreshProductRating(productId, tx);
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('You have already reviewed this product');
      }
      throw error;
    }

    return this.getOwnReview(reviewId);
  }

  /**
   * Saves the customer's rating of each product from an order as a verified, published review.
   * A product keeps one review per customer, so an earlier review (from an older order of the
   * same product) is deleted and replaced by the new one. Runs inside the caller's transaction.
   */
  async replaceOrderItemReviews(
    userId: string,
    reviews: ReadonlyArray<{ orderItemId: string; productId: string; rating: number; comment: string | null }>,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    for (const review of reviews) {
      await this.reviewsRepository.deleteUserProductReview(userId, review.productId, tx);
      await this.reviewsRepository.createReview(
        {
          id: generateUuidV7(),
          productId: review.productId,
          userId,
          orderItemId: review.orderItemId,
          rating: review.rating,
          comment: review.comment,
        },
        tx,
      );
      await this.refreshProductRating(review.productId, tx);
    }
  }

  /**
   * Backfill only (`npm run reviews:backfill`): publishes an older order-wide rating as a review of
   * each product the customer has not reviewed yet. Never throws.
   */
  async publishOrderRating(
    userId: string,
    items: ReadonlyArray<{ id: string; productId: string }>,
    input: { rating: number; comment?: string | null },
  ): Promise<void> {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.productId)) continue;
      seen.add(item.productId);

      try {
        if (await this.reviewsRepository.getExistingUserReview(userId, item.productId)) continue;
        await this.reviewsRepository.runInTransaction(async (tx) => {
          await this.reviewsRepository.createReview(
            {
              id: generateUuidV7(),
              productId: item.productId,
              userId,
              orderItemId: item.id,
              rating: input.rating,
              comment: input.comment ?? null,
            },
            tx,
          );
          await this.refreshProductRating(item.productId, tx);
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) continue;
        logger.error(`Failed to publish order rating as a review of product ${item.productId}`, error);
      }
    }
  }

  async updateReview(userId: string, reviewId: string, input: UpdateReviewBodyInput): Promise<OwnReviewResponse> {
    const review = await this.getOwnedReview(userId, reviewId);

    await this.reviewsRepository.runInTransaction(async (tx) => {
      await this.reviewsRepository.updateReview(
        review.id,
        {
          ...(input.rating !== undefined && { rating: input.rating }),
          ...(input.comment !== undefined && { comment: input.comment }),
        },
        tx,
      );
      await this.refreshProductRating(review.productId, tx);
    });

    return this.getOwnReview(review.id);
  }

  async deleteReview(userId: string, reviewId: string): Promise<void> {
    const review = await this.getOwnedReview(userId, reviewId);

    await this.reviewsRepository.runInTransaction(async (tx) => {
      await this.reviewsRepository.deleteReview(review.id, tx);
      await this.refreshProductRating(review.productId, tx);
    });
  }

  async getUserReviews(userId: string, query: OwnReviewsQueryInput): Promise<PaginatedOwnReviewsResponse> {
    const { items, total } = await this.reviewsRepository.getUserReviews(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return {
      items: items.map(toOwnReviewResponse),
      pagination: paginationMeta(query, total),
    };
  }

  // ---------------------------------------------------------------------------
  // Moderation (admin)
  // ---------------------------------------------------------------------------

  /**
   * Publishes or hides a review and refreshes the product rating stats, which only
   * count published reviews.
   */
  async moderateReview(reviewId: string, status: ReviewStatus): Promise<void> {
    const review = await this.reviewsRepository.getReviewById(reviewId);
    if (!review) {
      throw AppError.notFound('Review not found');
    }
    if (review.status === status) return;

    await this.reviewsRepository.runInTransaction(async (tx) => {
      await this.reviewsRepository.updateReviewStatus(review.id, status, tx);
      await this.refreshProductRating(review.productId, tx);
    });

    if (this.notifications) {
      try {
        await this.notifications.notifySafely(buildReviewModerationNotification(review, status));
      } catch (error) {
        logger.error(`Failed to notify review ${review.id} moderation`, error);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Public
  // ---------------------------------------------------------------------------

  async getProductReviews(productId: string, query: ProductReviewsQueryInput): Promise<PaginatedPublicReviewsResponse> {
    await this.assertPublicProduct(productId);

    const { items, total } = await this.reviewsRepository.getProductReviews(productId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      sort: query.sort,
    });

    return {
      items: items.map(toPublicReviewResponse),
      pagination: paginationMeta(query, total),
    };
  }

  async getRatingSummary(productId: string): Promise<RatingSummaryResponse> {
    await this.assertPublicProduct(productId);
    const groups = await this.reviewsRepository.getProductRatingSummary(productId);
    return summarize(groups);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async assertPublicProduct(productId: string): Promise<void> {
    const product = await this.reviewsRepository.findProductById(productId);
    if (!product || product.deletedAt !== null || product.status !== ProductStatus.ACTIVE) {
      throw AppError.notFound('Product not found');
    }
  }

  /** Another user's review is reported as not found so its existence is not disclosed. */
  private async getOwnedReview(userId: string, reviewId: string): Promise<ReviewRecord> {
    const review = await this.reviewsRepository.getReviewById(reviewId);
    if (!review || review.userId !== userId) {
      throw AppError.notFound('Review not found');
    }
    return review;
  }

  private async getOwnReview(reviewId: string): Promise<OwnReviewResponse> {
    const review = await this.reviewsRepository.getOwnReviewById(reviewId);
    if (!review) {
      throw AppError.notFound('Review not found');
    }
    return toOwnReviewResponse(review);
  }

  /** Keeps `Product.ratingAvg` / `ratingCount` in sync with published reviews. */
  private async refreshProductRating(productId: string, tx: Prisma.TransactionClient): Promise<void> {
    const summary = summarize(await this.reviewsRepository.getProductRatingSummary(productId, tx));
    await this.reviewsRepository.updateProductRatingStats(
      productId,
      { ratingAvg: summary.average, ratingCount: summary.total },
      tx,
    );
  }
}

function summarize(groups: Array<{ rating: number; count: number }>): RatingSummaryResponse {
  const distribution: RatingDistribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let total = 0;
  let sum = 0;

  for (const { rating, count } of groups) {
    if (rating >= 1 && rating <= 5) {
      distribution[rating as keyof RatingDistribution] += count;
      total += count;
      sum += rating * count;
    }
  }

  return {
    average: total === 0 ? 0 : Math.round((sum / total) * 100) / 100,
    total,
    distribution,
  };
}

function paginationMeta(query: { page: number; limit: number }, total: number): PaginationMeta {
  return {
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
}

/** "Sara Ahmed Hassan" -> "Sara H." */
export function toReviewerName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const [first] = parts;
  if (!first) return FALLBACK_REVIEWER_NAME;
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first;
}

function toPublicReviewResponse(review: PublicReviewRecord): PublicReviewResponse {
  return {
    rating: review.rating,
    comment: review.comment,
    reviewerName: toReviewerName(review.user.fullName),
    isVerifiedPurchase: review.orderItemId !== null,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function toOwnReviewResponse(review: OwnReviewRecord): OwnReviewResponse {
  return {
    id: review.id,
    rating: review.rating,
    comment: review.comment,
    status: review.status,
    product: review.product,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

import { AppError } from '../../../common/errors/AppError.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type { ReviewsService } from '../../reviews/reviews.service.js';
import type { AdminReviewResponse, Paginated } from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { ReviewListQueryInput, ReviewStatusBodyInput } from '../admin.validation.js';
import type { AdminReviewRecord, AdminReviewsRepository } from './reviews.repository.js';

export class AdminReviewsService {
  constructor(
    private readonly adminReviewsRepository: AdminReviewsRepository,
    private readonly reviewsService: ReviewsService,
    private readonly auditService: AuditService,
  ) {}

  async listReviews(query: ReviewListQueryInput): Promise<Paginated<AdminReviewResponse>> {
    const { items, total } = await this.adminReviewsRepository.listReviews({
      ...toSkipTake(query),
      search: query.search,
      status: query.status,
      productId: query.productId,
      rating: query.rating,
    });
    return { items: items.map(toReviewResponse), pagination: toPagination(query, total) };
  }

  async updateStatus(id: string, input: ReviewStatusBodyInput, audit: AuditActorContext): Promise<AdminReviewResponse> {
    const before = await this.adminReviewsRepository.findById(id);
    if (!before) {
      throw AppError.notFound('Review not found');
    }

    await this.reviewsService.moderateReview(id, input.status);

    const review = await this.adminReviewsRepository.findById(id);
    if (!review) {
      throw AppError.notFound('Review not found');
    }

    await this.auditService.log({
      ...audit,
      action: 'REVIEW_MODERATED',
      module: 'REVIEWS',
      entityType: 'ProductReview',
      entityId: id,
      oldValue: { status: before.status },
      newValue: { status: review.status },
    });
    return toReviewResponse(review);
  }
}

function toReviewResponse(review: AdminReviewRecord): AdminReviewResponse {
  const { images, ...product } = review.product;
  return {
    id: review.id,
    rating: review.rating,
    comment: review.comment,
    status: review.status,
    isVerifiedPurchase: review.orderItemId !== null,
    product: { ...product, imageUrl: images[0]?.url ?? null },
    reviewer: review.user,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

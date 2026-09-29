import type { ReviewStatus } from '../../generated/prisma/enums.js';

export type ReviewSort = 'newest' | 'highest' | 'lowest';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Public view: no review/user/order ids, reviewer shown by display name only. */
export interface PublicReviewResponse {
  rating: number;
  comment: string | null;
  reviewerName: string;
  isVerifiedPurchase: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedPublicReviewsResponse {
  items: PublicReviewResponse[];
  pagination: PaginationMeta;
}

/** Owner view: includes the review id (for update/delete) and the reviewed product. */
export interface OwnReviewResponse {
  id: string;
  rating: number;
  comment: string | null;
  status: ReviewStatus;
  product: { id: string; name: string; slug: string };
  createdAt: Date;
  updatedAt: Date;
}

export interface PaginatedOwnReviewsResponse {
  items: OwnReviewResponse[];
  pagination: PaginationMeta;
}

export type RatingDistribution = Record<1 | 2 | 3 | 4 | 5, number>;

export interface RatingSummaryResponse {
  average: number;
  total: number;
  distribution: RatingDistribution;
}

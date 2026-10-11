import { get, patch } from "./client";
import type {
  PaginatedResult,
  ReviewItem,
  ReviewStatus,
} from "@/types/admin";

export interface ReviewListQuery {
  page?: number;
  limit?: number;
  /** Reviewer name, product name or comment text. */
  search?: string;
  status?: ReviewStatus;
  productId?: string;
  rating?: number;
}

export async function getReviews(query?: ReviewListQuery): Promise<PaginatedResult<ReviewItem>> {
  return get<PaginatedResult<ReviewItem>>("/admin/reviews", query as Record<string, unknown>);
}

export async function updateReviewStatus(id: string, status: ReviewStatus): Promise<ReviewItem> {
  return patch<ReviewItem>(`/admin/reviews/${id}/status`, { status });
}

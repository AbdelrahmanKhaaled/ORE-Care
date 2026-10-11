/** `GET /products/:productId/reviews` item: published reviews only, the reviewer shown by display name. */
export interface ProductReview {
  rating: number;
  comment: string | null;
  reviewerName: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ProductReviewSort = "newest" | "highest" | "lowest";

export interface ProductReviewPage {
  items: ProductReview[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

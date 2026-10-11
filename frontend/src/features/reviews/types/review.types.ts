import type { ReviewItem, ReviewStatus } from "@/types/admin";

export type { ReviewItem, ReviewStatus };

export type RatingFilter = "" | "1" | "2" | "3" | "4" | "5";

export interface ReviewFilterValues {
  search: string;
  status: ReviewStatus | "";
  rating: RatingFilter;
}

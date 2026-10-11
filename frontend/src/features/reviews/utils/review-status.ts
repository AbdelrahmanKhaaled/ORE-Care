import type { ReviewListQuery } from "@/services/api/reviews.api";
import type { ReviewFilterValues, ReviewStatus } from "../types/review.types";

export const EMPTY_REVIEW_FILTERS: ReviewFilterValues = { search: "", status: "", rating: "" };

export const REVIEW_STATUS_LABEL: Record<ReviewStatus, string> = {
  PUBLISHED: "Published",
  HIDDEN: "Hidden",
};

export const STATUS_TABS: Array<{ value: ReviewStatus | ""; label: string }> = [
  { value: "", label: "All reviews" },
  { value: "PUBLISHED", label: "Published" },
  { value: "HIDDEN", label: "Hidden" },
];

export function hasActiveReviewFilters(filters: ReviewFilterValues): boolean {
  return filters.search.trim() !== "" || filters.status !== "" || filters.rating !== "";
}

export function toReviewQuery(
  filters: Pick<ReviewFilterValues, "status" | "rating">,
  search: string
): Omit<ReviewListQuery, "page" | "limit"> {
  return {
    search: search || undefined,
    status: filters.status || undefined,
    rating: filters.rating ? Number(filters.rating) : undefined,
  };
}

export function nextReviewStatus(status: ReviewStatus): ReviewStatus {
  return status === "PUBLISHED" ? "HIDDEN" : "PUBLISHED";
}

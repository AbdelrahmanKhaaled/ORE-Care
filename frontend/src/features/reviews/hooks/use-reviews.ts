"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getReviews, type ReviewListQuery } from "@/services/api/reviews.api";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, ReviewItem } from "@/types/admin";

export function useReviews(query: ReviewListQuery) {
  return useQuery<PaginatedResult<ReviewItem>>({
    queryKey: adminKeys.reviews.list(query),
    queryFn: () => getReviews(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

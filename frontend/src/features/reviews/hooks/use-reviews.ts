"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getReviews,
  updateReviewStatus,
  type ReviewListQuery,
} from "@/services/api/reviews.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { PaginatedResult, ReviewItem, ReviewStatus } from "@/types/admin";

export function useReviews(query: ReviewListQuery) {
  return useQuery<PaginatedResult<ReviewItem>>({
    queryKey: adminKeys.reviews.list(query),
    queryFn: () => getReviews(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 45,
  });
}

export function useUpdateReviewStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReviewStatus }) => updateReviewStatus(id, status),
    onSuccess: (data) => {
      notifySuccess(`Review marked as ${data.status}`);
      queryClient.invalidateQueries({ queryKey: adminKeys.reviews.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
    },
    onError: (error) => {
      notifyError(error, "Failed to update review status");
    },
  });
}

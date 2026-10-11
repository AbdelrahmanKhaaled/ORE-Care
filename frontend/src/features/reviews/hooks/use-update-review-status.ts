"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { updateReviewStatus } from "@/services/api/reviews.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { ReviewStatus } from "@/types/admin";
import { reviewStatusSchema } from "../schemas/review.schema";
import { describeReviewStatusError } from "../utils/review-errors";

/** Moderation changes a product's published rating (recalculated by the backend), so products and the dashboard refresh too. */
export function useUpdateReviewStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReviewStatus }) =>
      updateReviewStatus(id, reviewStatusSchema.parse({ status }).status),
    onSuccess: (review) => {
      queryClient.invalidateQueries({ queryKey: adminKeys.reviews.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.products.all });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
      notifySuccess(
        review.status === "HIDDEN"
          ? `${review.reviewer.fullName}'s review is now hidden from the storefront`
          : `${review.reviewer.fullName}'s review is now published`
      );
    },
    onError: (error) => {
      const info = describeReviewStatusError(error);
      if (info.refresh) queryClient.invalidateQueries({ queryKey: adminKeys.reviews.all });
      toast.error(info.message);
    },
  });
}

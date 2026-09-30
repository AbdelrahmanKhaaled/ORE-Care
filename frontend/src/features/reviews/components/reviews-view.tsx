"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { useReviews, useUpdateReviewStatus } from "../hooks/use-reviews";
import { ReviewsTable } from "./reviews-table";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { FilterSelect } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import type { ReviewItem, ReviewStatus } from "@/types/admin";

const PAGE_SIZE = 10;

export function ReviewsView() {
  const [status, setStatus] = React.useState<ReviewStatus | undefined>(undefined);
  const [rating, setRating] = React.useState<number | undefined>(undefined);
  const [page, setPage] = React.useState(1);

  const query = React.useMemo(() => ({ page, limit: PAGE_SIZE, status, rating }), [page, status, rating]);

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useReviews(query);
  const updateStatusMutation = useUpdateReviewStatus();

  function handleToggleStatus(review: ReviewItem) {
    updateStatusMutation.mutate({
      id: review.id,
      status: review.status === "PUBLISHED" ? "HIDDEN" : "PUBLISHED",
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Reviews"
        description="Moderate customer ratings and control which reviews are publicly visible."
        actions={
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            isLoading={isFetching && !isPending}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <FilterSelect
          label="Status"
          value={status ?? ""}
          onChange={(e) => {
            setStatus((e.target.value as ReviewStatus) || undefined);
            setPage(1);
          }}
        >
          <option value="">All reviews</option>
          <option value="PUBLISHED">Published</option>
          <option value="HIDDEN">Hidden</option>
        </FilterSelect>

        <FilterSelect
          label="Rating"
          value={rating ? String(rating) : ""}
          onChange={(e) => {
            setRating(e.target.value ? Number(e.target.value) : undefined);
            setPage(1);
          }}
        >
          <option value="">All ratings</option>
          <option value="5">5 stars</option>
          <option value="4">4 stars</option>
          <option value="3">3 stars</option>
          <option value="2">2 stars</option>
          <option value="1">1 star</option>
        </FilterSelect>
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="reviews" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <ReviewsTable
          reviews={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          pendingReviewId={updateStatusMutation.isPending ? updateStatusMutation.variables?.id : undefined}
          currentPage={data?.pagination?.page ?? 1}
          totalPages={data?.pagination?.totalPages ?? 1}
          totalItems={data?.pagination?.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onToggleStatus={handleToggleStatus}
        />
      )}
    </div>
  );
}

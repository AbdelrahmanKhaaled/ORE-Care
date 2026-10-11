"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { ReviewListQuery } from "@/services/api/reviews.api";
import { useReviews } from "../hooks/use-reviews";
import { reviewFiltersSchema } from "../schemas/review.schema";
import type { ReviewFilterValues, ReviewItem } from "../types/review.types";
import { EMPTY_REVIEW_FILTERS, hasActiveReviewFilters, toReviewQuery } from "../utils/review-status";
import { ReviewFilters } from "./review-filters";
import { ReviewStatusDialog } from "./review-status-dialog";
import { ReviewsAccessGate } from "./reviews-access-gate";
import { ReviewsTable } from "./reviews-table";

const PAGE_SIZE = 10;

export function ReviewsView() {
  return (
    <ReviewsAccessGate>
      <ReviewsModeration />
    </ReviewsAccessGate>
  );
}

function ReviewsModeration() {
  const [filters, setFilters] = React.useState<ReviewFilterValues>(EMPTY_REVIEW_FILTERS);
  const [page, setPage] = React.useState(1);
  const [moderating, setModerating] = React.useState<ReviewItem | null>(null);

  const validation = reviewFiltersSchema.safeParse(filters);
  const searchError = validation.success ? undefined : validation.error.issues[0]?.message;
  const debouncedSearch = useDebouncedValue(validation.success ? validation.data.search : "");

  const query = React.useMemo<ReviewListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      ...toReviewQuery({ status: filters.status, rating: filters.rating }, debouncedSearch),
    }),
    [page, debouncedSearch, filters.status, filters.rating]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useReviews(query);
  const hasFilters = hasActiveReviewFilters(filters);

  function handleFiltersChange(next: ReviewFilterValues) {
    setFilters(next);
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Operations"
        title="Reviews"
        description="Moderate customer ratings and decide which reviews appear on the storefront."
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

      <ReviewFilters value={filters} onChange={handleFiltersChange} error={searchError} />

      {error && !data ? (
        <ApiErrorState error={error} resource="reviews" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <ReviewsTable
          reviews={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onModerate={setModerating}
          emptyTitle={hasFilters ? "No matching reviews" : "No reviews yet"}
          emptyDescription={
            hasFilters
              ? "No reviews match your search, rating or visibility filter. Try widening the filters."
              : "Customer reviews appear here as soon as they're submitted on the storefront."
          }
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => handleFiltersChange(EMPTY_REVIEW_FILTERS)}>
                Clear filters
              </BrandButton>
            ) : undefined
          }
        />
      )}

      {moderating ? <ReviewStatusDialog review={moderating} onClose={() => setModerating(null)} /> : null}
    </div>
  );
}

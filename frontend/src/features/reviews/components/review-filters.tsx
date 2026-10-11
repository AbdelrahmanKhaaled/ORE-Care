"use client";

import { FilterXIcon, StarIcon } from "lucide-react";
import { SearchInput } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { cn } from "@/lib/utils";
import { RATING_VALUES, REVIEW_SEARCH_MAX } from "../schemas/review.schema";
import type { RatingFilter, ReviewFilterValues } from "../types/review.types";
import { EMPTY_REVIEW_FILTERS, STATUS_TABS, hasActiveReviewFilters } from "../utils/review-status";

const chipClass =
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const activeChip = "border-primary bg-primary font-semibold text-primary-foreground shadow-xs";
const idleChip = "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground";

export function ReviewFilters({
  value,
  onChange,
  error,
}: {
  value: ReviewFilterValues;
  onChange: (next: ReviewFilterValues) => void;
  error?: string;
}) {
  function toggleRating(rating: RatingFilter) {
    onChange({ ...value, rating: value.rating === rating ? "" : rating });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="Filter by visibility" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
          {STATUS_TABS.map((tab) => {
            const isActive = value.status === tab.value;
            return (
              <button
                key={tab.label}
                type="button"
                aria-pressed={isActive}
                onClick={() => onChange({ ...value, status: tab.value })}
                className={cn(chipClass, isActive ? activeChip : idleChip)}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <SearchInput
          value={value.search}
          onChange={(search) => onChange({ ...value, search })}
          placeholder="Search reviewer, product or comment"
          maxLength={REVIEW_SEARCH_MAX}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "review-search-error" : undefined}
          wrapperClassName="w-full lg:max-w-md"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Filter by rating" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
          {RATING_VALUES.map((rating) => {
            const isActive = value.rating === rating;
            return (
              <button
                key={rating}
                type="button"
                aria-pressed={isActive}
                aria-label={`${rating} star reviews`}
                onClick={() => toggleRating(rating)}
                className={cn(chipClass, "px-2.5", isActive ? activeChip : idleChip)}
              >
                {rating}
                <StarIcon
                  aria-hidden="true"
                  className={cn("size-3", isActive ? "fill-primary-foreground" : "fill-amber-400 text-amber-400")}
                />
              </button>
            );
          })}
        </div>

        {hasActiveReviewFilters(value) ? (
          <BrandButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(EMPTY_REVIEW_FILTERS)}
            leftIcon={<FilterXIcon className="size-3.5" />}
          >
            Clear filters
          </BrandButton>
        ) : null}
      </div>

      {error ? (
        <p id="review-search-error" role="alert" className="text-[11px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

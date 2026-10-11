"use client";

import { BadgeCheckIcon, StarIcon } from "lucide-react";
import { StatusBadge } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import type { ReviewStatus } from "../types/review.types";
import { REVIEW_STATUS_LABEL } from "../utils/review-status";

export function ReviewStatusBadge({ status, className }: { status: ReviewStatus; className?: string }) {
  return (
    <StatusBadge
      variant={status === "PUBLISHED" ? "published" : "hidden"}
      className={cn("whitespace-nowrap", className)}
    >
      {REVIEW_STATUS_LABEL[status]}
    </StatusBadge>
  );
}

/** Displays the 1–5 rating stored on the review; product averages are owned by the backend. */
export function StarRating({ rating, size = "sm", className }: { rating: number; size?: "sm" | "md"; className?: string }) {
  return (
    <span
      role="img"
      aria-label={`${rating} out of 5 stars`}
      className={cn("inline-flex items-center gap-0.5", className)}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <StarIcon
          key={star}
          aria-hidden="true"
          className={cn(
            size === "sm" ? "size-3.5" : "size-4",
            star <= rating ? "fill-amber-400 text-amber-400" : "fill-muted text-muted-foreground/30"
          )}
        />
      ))}
    </span>
  );
}

export function VerifiedPurchaseBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
      <BadgeCheckIcon className="size-3" aria-hidden="true" />
      Verified purchase
    </span>
  );
}

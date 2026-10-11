"use client";

import { ArrowRightIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useUpdateReviewStatus } from "../hooks/use-update-review-status";
import type { ReviewItem } from "../types/review.types";
import { nextReviewStatus } from "../utils/review-status";
import { ReviewStatusBadge, StarRating } from "./review-badges";

export function ReviewStatusDialog({ review, onClose }: { review: ReviewItem; onClose: () => void }) {
  const mutation = useUpdateReviewStatus();
  const target = nextReviewStatus(review.status);
  const isHide = target === "HIDDEN";

  function close() {
    if (!mutation.isPending) onClose();
  }

  function confirm() {
    mutation.mutate({ id: review.id, status: target }, { onSettled: onClose });
  }

  return (
    <ModalDialog
      isOpen
      onClose={close}
      title={isHide ? "Hide this review?" : "Publish this review?"}
      description={`By ${review.reviewer.fullName} · ${formatDate(review.createdAt)}`}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={close} disabled={mutation.isPending}>
            Keep as is
          </BrandButton>
          <BrandButton
            variant={isHide ? "destructive" : "primary"}
            size="sm"
            onClick={confirm}
            isLoading={mutation.isPending}
            leftIcon={isHide ? <EyeOffIcon className="size-3.5" /> : <EyeIcon className="size-3.5" />}
            autoFocus
          >
            {isHide ? "Hide review" : "Publish review"}
          </BrandButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-3">
          <ProductThumbnail src={review.product.imageUrl} alt={review.product.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-foreground">{review.product.name}</p>
            <StarRating rating={review.rating} className="mt-0.5" />
          </div>
          <div className="flex items-center gap-1.5">
            <ReviewStatusBadge status={review.status} />
            <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <ReviewStatusBadge status={target} />
          </div>
        </div>

        {review.comment ? (
          <blockquote className="max-h-40 overflow-y-auto rounded-lg border-s-2 border-primary/40 bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground/85">
            {review.comment}
          </blockquote>
        ) : (
          <p className="text-xs italic text-muted-foreground">Rating only — no written comment.</p>
        )}

        <p
          className={cn(
            "rounded-lg p-3 text-xs leading-relaxed",
            isHide
              ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
              : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          )}
        >
          {isHide
            ? "The review disappears from the storefront and no longer counts toward the product's rating."
            : "The review becomes visible on the storefront and counts toward the product's rating again."}
        </p>
      </div>
    </ModalDialog>
  );
}

"use client";

import { CheckCircle2Icon, EyeIcon, EyeOffIcon, MessageSquareTextIcon } from "lucide-react";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { RatingBadge, StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { formatDate, humanizeEnum } from "@/lib/format";
import type { ReviewItem } from "@/types/admin";

interface ReviewsTableProps {
  reviews: ReviewItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  pendingReviewId?: string;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onToggleStatus: (review: ReviewItem) => void;
}

export function ReviewsTable({
  reviews,
  isLoading,
  isRefreshing,
  pendingReviewId,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onToggleStatus,
}: ReviewsTableProps) {
  return (
    <DataTableContainer label="Reviews" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[900px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Rating</th>
            <th scope="col" className="p-4">Product</th>
            <th scope="col" className="p-4">Customer</th>
            <th scope="col" className="p-4">Review</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">Date</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Moderation</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={7} rows={6} />
        ) : reviews.length === 0 ? (
          <TableStateRow colSpan={7}>
            <TableEmptyState
              icon={MessageSquareTextIcon}
              title="No reviews found"
              description="No customer reviews match your status or rating filter."
            />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {reviews.map((review) => {
              const isPublished = review.status === "PUBLISHED";
              return (
                <tr key={review.id} className="transition-colors hover:bg-primary/[0.03]">
                  <td className="p-4">
                    <RatingBadge rating={review.rating} />
                  </td>

                  <td className="max-w-[180px] p-4 font-semibold text-foreground">
                    <span className="block truncate">{review.product.name}</span>
                  </td>

                  <td className="p-4">
                    <div className="flex flex-col text-[11px]">
                      <span className="font-semibold text-foreground">{review.reviewer.fullName}</span>
                      {review.isVerifiedPurchase && (
                        <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2Icon className="size-3" aria-hidden="true" /> Verified buyer
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="max-w-sm p-4">
                    {review.comment ? (
                      <p className="line-clamp-2 text-[11px] leading-relaxed text-foreground">{review.comment}</p>
                    ) : (
                      <span className="text-[11px] italic text-muted-foreground">No written comment</span>
                    )}
                  </td>

                  <td className="p-4">
                    <StatusBadge variant={isPublished ? "published" : "hidden"}>
                      {humanizeEnum(review.status)}
                    </StatusBadge>
                  </td>

                  <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDate(review.createdAt)}</td>

                  <td className="p-4 text-right">
                    <BrandButton
                      variant={isPublished ? "outline" : "primary"}
                      size="xs"
                      onClick={() => onToggleStatus(review)}
                      isLoading={pendingReviewId === review.id}
                      disabled={Boolean(pendingReviewId) && pendingReviewId !== review.id}
                      leftIcon={isPublished ? <EyeOffIcon className="size-3" /> : <EyeIcon className="size-3" />}
                      aria-label={`${isPublished ? "Hide" : "Publish"} review by ${review.reviewer.fullName}`}
                    >
                      {isPublished ? "Hide" : "Publish"}
                    </BrandButton>
                  </td>
                </tr>
              );
            })}
          </tbody>
        )}
      </table>

      {!isLoading && totalItems > 0 && (
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={onPageChange}
        />
      )}
    </DataTableContainer>
  );
}

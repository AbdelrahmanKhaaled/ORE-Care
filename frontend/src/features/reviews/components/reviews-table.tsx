"use client";

import type { ReactNode } from "react";
import { EyeIcon, EyeOffIcon, MessageSquareTextIcon } from "lucide-react";
import { PermissionLink } from "@/components/shared/permission-link";
import {
  DataTableContainer,
  TableEmptyState,
  TablePagination,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { BrandButton } from "@/design-system/components/buttons";
import { Can } from "@/components/shared/can";
import { ProductThumbnail } from "@/features/products/components/product-thumbnail";
import { UserAvatar } from "@/features/users/components/user-badges";
import { formatDate, formatTime } from "@/lib/format";
import type { ReviewItem } from "../types/review.types";
import { ReviewStatusBadge, StarRating, VerifiedPurchaseBadge } from "./review-badges";
import { ReviewComment } from "./review-comment";

const COLUMN_COUNT = 7;

interface ReviewsTableProps {
  reviews: ReviewItem[];
  isLoading: boolean;
  isRefreshing?: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onModerate: (review: ReviewItem) => void;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}

export function ReviewsTable({
  reviews,
  isLoading,
  isRefreshing,
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onModerate,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: ReviewsTableProps) {
  return (
    <DataTableContainer label="Reviews" isRefreshing={isRefreshing}>
      <table className="w-full min-w-[1040px] text-left text-xs">
        <thead className={tableHeadClass}>
          <tr>
            <th scope="col" className="p-4">Reviewer</th>
            <th scope="col" className="p-4">Product</th>
            <th scope="col" className="p-4">Rating</th>
            <th scope="col" className="p-4">Comment</th>
            <th scope="col" className="p-4">Status</th>
            <th scope="col" className="p-4">Created</th>
            <th scope="col" className="p-4 text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>

        {isLoading ? (
          <TableSkeletonRows cols={COLUMN_COUNT} rows={6} leading="avatar" />
        ) : reviews.length === 0 ? (
          <TableStateRow colSpan={COLUMN_COUNT}>
            <TableEmptyState
              icon={MessageSquareTextIcon}
              title={emptyTitle}
              description={emptyDescription}
              action={emptyAction}
            />
          </TableStateRow>
        ) : (
          <tbody className="divide-y divide-border/60">
            {reviews.map((review, index) => {
              const isPublished = review.status === "PUBLISHED";
              return (
                <tr
                  key={review.id}
                  className={`align-top transition-colors animate-in fade-in hover:bg-primary/[0.03] ${isPublished ? "" : "bg-muted/25"}`}
                  style={{ animationDelay: `${Math.min(index, 10) * 25}ms`, animationFillMode: "backwards" }}
                >
                  <td className="p-4">
                    <div className="flex items-start gap-2.5">
                      <UserAvatar name={review.reviewer.fullName} size="sm" />
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <PermissionLink
                          permission="users.view"
                          href={`/users/${review.reviewer.id}`}
                          className="max-w-[160px] truncate font-semibold text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          fallbackClassName="max-w-[160px] truncate font-semibold text-foreground"
                        >
                          {review.reviewer.fullName}
                        </PermissionLink>
                        {review.isVerifiedPurchase ? <VerifiedPurchaseBadge /> : null}
                      </div>
                    </div>
                  </td>

                  <td className="p-4">
                    <div className="flex items-center gap-2.5">
                      <ProductThumbnail src={review.product.imageUrl} alt={review.product.name} className="size-9" />
                      <PermissionLink
                        permission="products.update"
                        href={`/products/${review.product.id}`}
                        className="line-clamp-2 max-w-[180px] font-medium text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        fallbackClassName="line-clamp-2 max-w-[180px] font-medium text-foreground"
                      >
                        {review.product.name}
                      </PermissionLink>
                    </div>
                  </td>

                  <td className="whitespace-nowrap p-4">
                    <StarRating rating={review.rating} />
                  </td>

                  <td className="max-w-[320px] p-4 leading-relaxed text-foreground/85">
                    <ReviewComment comment={review.comment} />
                  </td>

                  <td className="p-4">
                    <ReviewStatusBadge status={review.status} />
                  </td>

                  <td className="whitespace-nowrap p-4 text-muted-foreground">
                    <time dateTime={review.createdAt} className="flex flex-col">
                      <span className="text-foreground/85">{formatDate(review.createdAt)}</span>
                      <span className="text-[11px]">{formatTime(review.createdAt)}</span>
                    </time>
                  </td>

                  <td className="p-4 text-right">
                    <Can permission="reviews.moderate">
                      <BrandButton
                        variant={isPublished ? "dangerOutline" : "brandOutline"}
                        size="xs"
                        onClick={() => onModerate(review)}
                        leftIcon={isPublished ? <EyeOffIcon className="size-3" /> : <EyeIcon className="size-3" />}
                        aria-label={`${isPublished ? "Hide" : "Publish"} review by ${review.reviewer.fullName}`}
                      >
                        {isPublished ? "Hide" : "Publish"}
                      </BrandButton>
                    </Can>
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

"use client";

import * as React from "react";
import { ChevronLeftIcon, ChevronRightIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandButton } from "./buttons";
import { EmptyState } from "@/components/ui/errors/empty-state";
import { SkeletonTableRows, type SkeletonTableRowsProps } from "@/components/ui/loading/skeleton-table";

export interface DataTableContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Accessible name for the horizontally scrollable region. */
  label?: string;
  /** Dims the table while a background refetch (page change, filter) is running. */
  isRefreshing?: boolean;
}

export function DataTableContainer({
  className,
  children,
  label = "Data table",
  isRefreshing,
  ...props
}: DataTableContainerProps) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-card shadow-xs",
        className
      )}
      aria-busy={isRefreshing || undefined}
      {...props}
    >
      {isRefreshing ? (
        <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-primary/10">
          <div className="h-full w-1/3 animate-[table-progress_1.1s_ease-in-out_infinite] bg-primary" />
        </div>
      ) : null}
      <div
        role="region"
        aria-label={label}
        tabIndex={0}
        className={cn(
          "overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring",
          isRefreshing && "opacity-70 transition-opacity"
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Shared header row styling so every admin table reads the same. */
export const tableHeadClass =
  "border-b border-border bg-muted/50 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground [&_th]:whitespace-nowrap";

/** Single full-width row for empty/error content inside a `<table>`. */
export function TableStateRow({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <tbody>
      <tr>
        <td colSpan={colSpan} className="p-0">
          {children}
        </td>
      </tr>
    </tbody>
  );
}

export function TableEmptyState({
  title = "No results found",
  description = "Try adjusting your search query or active filters.",
  icon,
  action,
}: {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
}) {
  return <EmptyState icon={icon} title={title} description={description} action={action} compact />;
}

export function TablePagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  className,
}: {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  className?: string;
}) {
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground sm:px-5",
        className
      )}
    >
      <div aria-live="polite">
        Showing <span className="font-semibold text-foreground">{startItem}</span> to{" "}
        <span className="font-semibold text-foreground">{endItem}</span> of{" "}
        <span className="font-semibold text-foreground">{totalItems}</span> results
      </div>

      <div className="flex items-center gap-1.5">
        <BrandButton
          variant="outline"
          size="xs"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          leftIcon={<ChevronLeftIcon className="size-3.5" />}
          aria-label="Previous page"
        >
          <span className="hidden sm:inline">Previous</span>
        </BrandButton>

        <span className="px-2 font-medium tabular-nums">
          Page {currentPage} of {Math.max(1, totalPages)}
        </span>

        <BrandButton
          variant="outline"
          size="xs"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          rightIcon={<ChevronRightIcon className="size-3.5" />}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
        </BrandButton>
      </div>
    </nav>
  );
}

export function TableSkeletonRows(props: SkeletonTableRowsProps) {
  return <SkeletonTableRows {...props} />;
}

"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type PageItem = number | "gap-start" | "gap-end";

/** First, last and the current page with one neighbour on each side; gaps collapse the rest. */
export function pageItems(page: number, totalPages: number): PageItem[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);
  const items: PageItem[] = [1];
  if (start > 2) items.push("gap-start");
  for (let current = start; current <= end; current += 1) items.push(current);
  if (end < totalPages - 1) items.push("gap-end");
  items.push(totalPages);
  return items;
}

interface PaginationProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  className?: string;
}

export function Pagination({ page, totalPages, onPageChange, disabled = false, className }: PaginationProps) {
  if (totalPages <= 1) return null;

  return (
    <nav aria-label="Pagination" className={cn("flex items-center justify-center gap-2", className)}>
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous page"
        disabled={disabled || page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft aria-hidden="true" />
      </Button>

      <ol className="hidden items-center gap-1.5 sm:flex">
        {pageItems(page, totalPages).map((item) =>
          typeof item === "number" ? (
            <li key={item}>
              <button
                type="button"
                aria-label={`Page ${item}`}
                aria-current={item === page ? "page" : undefined}
                disabled={disabled}
                onClick={() => item !== page && onPageChange(item)}
                className={cn(
                  "flex size-11 items-center justify-center rounded-full text-sm font-semibold transition-colors disabled:opacity-60",
                  item === page ? "bg-brand-600 text-white shadow-glow" : "text-ink-soft hover:bg-lavender hover:text-brand-700",
                )}
              >
                {item}
              </button>
            </li>
          ) : (
            <li key={item} aria-hidden="true" className="px-1 text-subtle">
              …
            </li>
          ),
        )}
      </ol>
      <p className="min-w-24 text-center text-sm font-semibold text-ink-soft sm:hidden" aria-live="polite">
        Page {page} of {totalPages}
      </p>

      <Button
        variant="outline"
        size="icon"
        aria-label="Next page"
        disabled={disabled || page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </nav>
  );
}

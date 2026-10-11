import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const CELL_WIDTHS = ["w-20", "w-28", "w-16", "w-24", "w-14", "w-20", "w-12"];

export interface SkeletonTableRowsProps {
  cols?: number;
  rows?: number;
  /** Shape of the first column: plain text, a round avatar, or a square product thumbnail. */
  leading?: "text" | "avatar" | "media";
}

/** `<tbody>` placeholder that drops into any existing `<table>` without shifting column widths. */
export function SkeletonTableRows({ cols = 5, rows = 5, leading = "text" }: SkeletonTableRowsProps) {
  return (
    <tbody aria-busy="true" aria-label="Loading rows">
      {Array.from({ length: rows }, (_, rowIndex) => (
        <tr key={rowIndex} className="border-b border-border/50 last:border-0">
          {Array.from({ length: cols }, (_, colIndex) => (
            <td key={colIndex} className={cn("p-4", colIndex === cols - 1 && "text-right")}>
              {colIndex === 0 && leading !== "text" ? (
                <div className="flex items-center gap-3">
                  <Skeleton className={cn("shrink-0", leading === "avatar" ? "size-8 rounded-full" : "size-10 rounded-lg")} />
                  <div className="flex flex-col gap-1.5">
                    <Skeleton className="h-3.5 w-32" />
                    <Skeleton className="h-2.5 w-20" />
                  </div>
                </div>
              ) : (
                <Skeleton
                  className={cn(
                    "h-4 rounded",
                    colIndex === cols - 1 ? "ms-auto w-16" : CELL_WIDTHS[colIndex % CELL_WIDTHS.length],
                  )}
                />
              )}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

/** Standalone table placeholder for places that do not render their own `<table>` yet. */
export function SkeletonTable({ className, ...rowProps }: SkeletonTableRowsProps & { className?: string }) {
  return (
    <div
      role="status"
      aria-label="Loading table"
      className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-xs", className)}
    >
      <div className="border-b border-border bg-muted/40 px-4 py-3">
        <Skeleton className="h-3 w-40" />
      </div>
      <table className="w-full">
        <SkeletonTableRows {...rowProps} />
      </table>
    </div>
  );
}

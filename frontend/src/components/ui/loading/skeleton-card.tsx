import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Placeholder shaped like `MetricCard`, so the grid keeps its height while data loads. */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("relative overflow-hidden rounded-xl border border-border bg-card p-5 shadow-xs", className)}
    >
      <div className="absolute inset-x-0 top-0 h-1 bg-muted" />
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-8 w-32" />
        </div>
        <Skeleton className="size-11 rounded-xl" />
      </div>
      <div className="mt-4 border-t border-border/60 pt-3">
        <Skeleton className="h-3 w-28" />
      </div>
    </div>
  );
}

export function SkeletonCardGrid({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading metrics" className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-4", className)}>
      {Array.from({ length: count }, (_, index) => (
        <SkeletonCard key={index} />
      ))}
    </div>
  );
}

/** Rows for compact list cards (recent orders, stock alerts, detail drawers). */
export function SkeletonList({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={cn("divide-y divide-border/40", className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-3 py-2.5">
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-3/5" />
            <Skeleton className="h-2.5 w-2/5" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

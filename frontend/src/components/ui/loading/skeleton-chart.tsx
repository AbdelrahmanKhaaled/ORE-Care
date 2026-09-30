import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const BAR_HEIGHTS = ["45%", "70%", "55%", "85%", "60%", "75%", "50%", "90%"];

/** Chart-shaped placeholder; also used as the `loading` fallback for dynamically imported charts. */
export function SkeletonChart({ className, bars = 8 }: { className?: string; bars?: number }) {
  return (
    <div role="status" aria-label="Loading chart" className={cn("flex h-72 w-full flex-col gap-3", className)}>
      <div className="flex flex-1 items-end gap-3 border-b border-l border-border/60 px-3 pb-1">
        {Array.from({ length: bars }, (_, index) => (
          <Skeleton
            key={index}
            className="flex-1 rounded-t-md rounded-b-none"
            style={{ height: BAR_HEIGHTS[index % BAR_HEIGHTS.length] }}
          />
        ))}
      </div>
      <div className="flex justify-between px-3">
        {Array.from({ length: Math.min(bars, 6) }, (_, index) => (
          <Skeleton key={index} className="h-2.5 w-8" />
        ))}
      </div>
    </div>
  );
}

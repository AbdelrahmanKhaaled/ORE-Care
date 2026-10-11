import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

interface RatingProps {
  value: number;
  count: number;
  className?: string;
}

/** The app's orange star with the average; products without reviews say so instead of "0.0". */
export function Rating({ value, count, className }: RatingProps) {
  if (count <= 0) {
    return <span className={cn("text-xs font-medium text-muted", className)}>No reviews yet</span>;
  }

  const average = value.toFixed(1);
  return (
    <span
      className={cn("inline-flex items-center gap-1 text-xs font-semibold text-ink-soft", className)}
      aria-label={`Rated ${average} out of 5 from ${count} ${count === 1 ? "review" : "reviews"}`}
    >
      <Star aria-hidden="true" className="size-3.5 fill-rating text-rating" />
      <span aria-hidden="true">{average}</span>
      <span aria-hidden="true" className="font-medium text-muted max-sm:hidden">
        ({count})
      </span>
    </span>
  );
}

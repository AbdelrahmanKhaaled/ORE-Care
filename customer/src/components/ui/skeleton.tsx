import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** Lavender shimmer placeholder; shape it with size and radius classes. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-shimmer rounded-xs bg-[linear-gradient(90deg,var(--color-lavender)_0%,var(--color-lavender-strong)_40%,var(--color-lavender)_80%)] bg-[length:200%_100%]",
        className,
      )}
      {...props}
    />
  );
}

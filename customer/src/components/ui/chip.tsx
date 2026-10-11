import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

interface ChipProps extends ComponentProps<"button"> {
  selected?: boolean;
}

/** Selectable pill: solid indigo when active, white with a hairline border otherwise (skin quiz, filters). */
export function Chip({ selected = false, className, type = "button", ...props }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-[background-color,border-color,color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        selected
          ? "border-brand-600 bg-brand-600 text-white shadow-glow"
          : "border-line-strong bg-surface text-ink-soft hover:border-brand-300 hover:text-brand-700",
        className,
      )}
      {...props}
    />
  );
}

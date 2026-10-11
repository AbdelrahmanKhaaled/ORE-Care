"use client";

import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";

export interface FilterOption {
  /** `null` is the "All" option. */
  value: string | null;
  label: string;
}

interface FilterChipsProps {
  label: string;
  options: FilterOption[];
  value: string | null;
  onChange: (value: string | null) => void;
  className?: string;
}

/** The app's horizontally scrolling filter pills ("All · Moisturizers · Serums · Cleansers"). */
export function FilterChips({ label, options, value, onChange, className }: FilterChipsProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("scrollbar-none -mx-5 flex gap-2 overflow-x-auto px-5 py-1 md:mx-0 md:flex-wrap md:px-0", className)}
    >
      {options.map((option) => (
        <Chip
          key={option.value ?? "all"}
          selected={option.value === value}
          onClick={() => option.value !== value && onChange(option.value)}
          className="shrink-0"
        >
          {option.label}
        </Chip>
      ))}
    </div>
  );
}

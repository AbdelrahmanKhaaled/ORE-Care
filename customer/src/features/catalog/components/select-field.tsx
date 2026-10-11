"use client";

import { ChevronDown } from "lucide-react";
import { useId } from "react";

import { cn } from "@/lib/utils";

interface SelectFieldProps<TValue extends string> {
  label: string;
  value: TValue;
  options: { value: TValue; label: string }[];
  onChange: (value: TValue) => void;
  /** Hide the visible label on phones where space is tight; it stays available to screen readers. */
  compactLabel?: boolean;
  className?: string;
}

/** Native select in the pill style, so keyboard and mobile pickers work without extra code. */
export function SelectField<TValue extends string>({
  label,
  value,
  options,
  onChange,
  compactLabel = false,
  className,
}: SelectFieldProps<TValue>) {
  const id = useId();
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <label htmlFor={id} className={cn("text-sm font-medium whitespace-nowrap text-muted", compactLabel && "max-sm:sr-only")}>
        {label}
      </label>
      <div className="relative min-w-0 flex-1 sm:flex-none">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value as TValue)}
          className="h-10 w-full cursor-pointer sm:max-w-60 appearance-none truncate rounded-full border border-line-strong bg-surface pr-10 pl-4 text-sm font-semibold text-ink-soft transition-colors hover:border-brand-300 focus-visible:border-brand-500"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted" />
      </div>
    </div>
  );
}

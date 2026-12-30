"use client";

import type { ReactNode } from "react";
import { CheckIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const fieldClass =
  "w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-2xs placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus:ring-destructive/20";

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-xs font-semibold text-foreground">
        {label}
        {required ? <span className="ms-0.5 text-destructive" aria-hidden="true">*</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[11px] font-medium text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[11px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Props that connect an input to its FormField label, error and hint. */
export function describedBy(id: string, error?: string, hint?: string) {
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  } as const;
}

export function ChipMultiSelect({
  label,
  options,
  value,
  onChange,
  isLoading,
  error,
  emptyText = "No options available",
  max = 20,
  countText = (count) => `${count} selected`,
}: {
  label: string;
  options: Array<{ id: string; name: string }>;
  value: string[];
  onChange: (next: string[]) => void;
  isLoading?: boolean;
  error?: string;
  emptyText?: string;
  max?: number;
  /** Wording of the selection counter, for screens in another language. */
  countText?: (count: number) => string;
}) {
  const selected = new Set(value);

  function toggle(id: string) {
    if (selected.has(id)) {
      onChange(value.filter((item) => item !== id));
    } else if (value.length < max) {
      onChange([...value, id]);
    }
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 flex w-full items-center justify-between text-xs font-semibold text-foreground">
        <span>{label}</span>
        {value.length > 0 ? (
          <span className="text-[11px] font-medium text-muted-foreground">{countText(value.length)}</span>
        ) : null}
      </legend>
      {isLoading ? (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-7 w-20 rounded-full" />
          ))}
        </div>
      ) : options.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {options.map((option) => {
            const isSelected = selected.has(option.id);
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggle(option.id)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "border-primary/40 bg-primary/10 text-primary dark:bg-primary/20"
                    : "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground"
                )}
              >
                {isSelected ? <CheckIcon className="size-3" aria-hidden="true" /> : null}
                {option.name}
              </button>
            );
          })}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-[11px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

export function ToggleSwitch({
  id,
  checked,
  onChange,
  label,
  description,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-xs font-semibold text-foreground">
          {label}
        </label>
        {description ? <p className="text-[11px] text-muted-foreground">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        // The thumb moves with physical offsets, so the control itself stays left-to-right inside right-to-left screens.
        dir="ltr"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          checked ? "bg-primary" : "bg-muted-foreground/30"
        )}
      >
        <span
          className={cn(
            "inline-block size-4 rounded-full bg-white shadow-sm transition-transform",
            checked ? "translate-x-4.5" : "translate-x-0.5"
          )}
        />
      </button>
    </div>
  );
}

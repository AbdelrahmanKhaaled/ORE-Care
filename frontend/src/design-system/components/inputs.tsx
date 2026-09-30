"use client";

import * as React from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder?: string;
  wrapperClassName?: string;
}

export function SearchInput({
  value,
  onChange,
  onClear,
  placeholder = "Search...",
  className,
  wrapperClassName,
  ...props
}: SearchInputProps) {
  return (
    <div role="search" className={cn("relative flex items-center", wrapperClassName)}>
      <SearchIcon className="absolute left-3 size-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={props["aria-label"] ?? placeholder}
        className={cn(
          "h-9 w-full rounded-lg border border-border bg-card pl-9 pr-8 text-sm text-foreground shadow-2xs placeholder:text-muted-foreground/80 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 [&::-webkit-search-cancel-button]:hidden",
          className
        )}
        {...props}
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            onClear?.();
          }}
          aria-label="Clear search"
          className="absolute right-2.5 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <XIcon className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export interface FilterSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  wrapperClassName?: string;
}

export function FilterSelect({
  label,
  children,
  className,
  wrapperClassName,
  ...props
}: FilterSelectProps) {
  return (
    <label className={cn("flex items-center gap-2", wrapperClassName)}>
      {label && <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">{label}</span>}
      <select
        className={cn(
          "h-9 min-w-0 rounded-lg border border-border bg-card px-3 py-1 text-xs font-medium text-foreground shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30",
          className
        )}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

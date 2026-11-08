"use client";

import * as React from "react";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ShippingOption } from "@/types/admin";

interface SearchableSelectProps {
  label: string;
  value: number | null;
  options: ShippingOption[] | undefined;
  onChange: (value: number | null) => void;
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  error?: string | null;
  /** Shown when the parent selection is missing (e.g. "Select a region first"). */
  disabledHint?: string;
  required?: boolean;
  invalid?: string;
}

const optionText = (option: ShippingOption) =>
  option.arabicName && option.arabicName !== option.name ? `${option.name} · ${option.arabicName}` : option.name;

/** Accessible combobox: type to filter by English or Arabic name, arrows to move, Enter to pick, Escape to close. */
export function SearchableSelect({
  label, value, options, onChange, placeholder = "Select", disabled, loading, error, disabledHint, required, invalid,
}: SearchableSelectProps) {
  const id = React.useId();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const selected = options?.find((option) => option.id === value) ?? null;
  const term = query.trim().toLocaleLowerCase();
  const filtered = (options ?? []).filter((option) =>
    !term || option.name.toLocaleLowerCase().includes(term) || (option.arabicName ?? "").toLocaleLowerCase().includes(term));
  const unavailable = disabled || loading || !!error;

  React.useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const choose = (option: ShippingOption) => { onChange(option.id); setOpen(false); setQuery(""); };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((i) => Math.min(i + 1, filtered.length - 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (event.key === "Enter") { if (open && filtered[active]) { event.preventDefault(); choose(filtered[active]); } }
    else if (event.key === "Escape") { setOpen(false); setQuery(""); }
  };

  const status = loading ? "Loading…" : error ? null : disabled ? disabledHint : null;

  return (
    <div ref={rootRef} className="relative flex min-w-0 flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium">{label}{required ? <span className="text-destructive"> *</span> : null}</label>
      <div className="relative">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-invalid={!!invalid || undefined}
          aria-activedescendant={open && filtered[active] ? `${id}-${filtered[active].id}` : undefined}
          disabled={unavailable}
          value={open ? query : selected ? optionText(selected) : ""}
          placeholder={status ?? (selected ? optionText(selected) : placeholder)}
          onFocus={() => { setOpen(true); setActive(0); }}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); setActive(0); }}
          onKeyDown={onKeyDown}
          autoComplete="off"
          className={cn(
            "h-9 w-full rounded-lg border border-border bg-card pl-3 pr-8 text-sm shadow-2xs placeholder:text-muted-foreground/80 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-60",
            invalid && "border-destructive",
          )}
        />
        <ChevronDownIcon className="pointer-events-none absolute right-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
      </div>
      {open && !unavailable ? (
        <ul id={`${id}-list`} role="listbox" aria-label={label}
          className="absolute top-full z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-md">
          {filtered.length === 0 ? (
            <li className="px-2 py-1.5 text-muted-foreground">{options?.length ? "No matches" : "No options available"}</li>
          ) : filtered.map((option, index) => (
            <li
              key={option.id}
              id={`${id}-${option.id}`}
              role="option"
              aria-selected={option.id === value}
              onMouseDown={(event) => { event.preventDefault(); choose(option); }}
              onMouseEnter={() => setActive(index)}
              className={cn("flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5", index === active && "bg-muted")}
            >
              <span className="truncate">{optionText(option)}</span>
              {option.id === value ? <CheckIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <span role="alert" className="text-xs text-destructive">{error}</span> : null}
      {!error && invalid ? <span className="text-xs text-destructive">{invalid}</span> : null}
      {!error && !loading && !disabled && options && options.length === 0 ? (
        <span className="text-xs text-muted-foreground">No options are configured in Logestechs.</span>) : null}
    </div>
  );
}

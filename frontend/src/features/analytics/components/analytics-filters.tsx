"use client";

import { CalendarRangeIcon } from "lucide-react";
import { FilterSelect } from "@/design-system/components/inputs";
import { cn } from "@/lib/utils";
import { RANGE_PRESETS, TOP_N_OPTIONS } from "../schemas/analytics.schema";
import type { AnalyticsFilterValues, RangePreset, TopN } from "../types/analytics.types";
import { PRESET_LABEL, presetRange } from "../utils/analytics-range";

const chipClass =
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const activeChip = "border-primary bg-primary font-semibold text-primary-foreground shadow-xs";
const idleChip = "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground";

const dateInputClass =
  "h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-destructive/20";

export interface AnalyticsFilterErrors {
  from?: string;
  to?: string;
}

export function AnalyticsFilters({
  value,
  today,
  errors,
  onChange,
}: {
  value: AnalyticsFilterValues;
  today: string;
  errors: AnalyticsFilterErrors;
  onChange: (next: AnalyticsFilterValues) => void;
}) {
  function selectPreset(preset: RangePreset) {
    if (preset === value.preset) return;
    if (preset === "custom") {
      onChange({ ...value, preset, ...(value.preset === "all" ? presetRange("custom", today) : {}) });
      return;
    }
    onChange({ ...value, preset, ...presetRange(preset, today) });
  }

  const errorMessage = errors.from ?? errors.to;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xs sm:p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="Date range" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
          {RANGE_PRESETS.map((preset) => {
            const isActive = value.preset === preset;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={isActive}
                onClick={() => selectPreset(preset)}
                className={cn(chipClass, isActive ? activeChip : idleChip)}
              >
                {preset === "custom" ? <CalendarRangeIcon className="size-3.5" aria-hidden="true" /> : null}
                {PRESET_LABEL[preset]}
              </button>
            );
          })}
        </div>

        <FilterSelect
          label="Rank top"
          value={value.top}
          onChange={(event) => onChange({ ...value, top: Number(event.target.value) as TopN })}
          aria-label="Number of products and categories to rank"
        >
          {TOP_N_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </FilterSelect>
      </div>

      {value.preset === "custom" ? (
        <div className="flex flex-wrap items-end gap-3 animate-in fade-in slide-in-from-top-1 duration-200">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">From</span>
            <input
              type="date"
              value={value.from}
              max={value.to || today}
              onChange={(event) => onChange({ ...value, from: event.target.value })}
              aria-invalid={errors.from ? true : undefined}
              aria-describedby={errors.from ? "analytics-range-error" : undefined}
              className={dateInputClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">To</span>
            <input
              type="date"
              value={value.to}
              min={value.from || undefined}
              max={today}
              onChange={(event) => onChange({ ...value, to: event.target.value })}
              aria-invalid={errors.to ? true : undefined}
              aria-describedby={errors.to ? "analytics-range-error" : undefined}
              className={dateInputClass}
            />
          </label>
          <p className="pb-2 text-[11px] text-muted-foreground">Dates are whole days in UTC.</p>
        </div>
      ) : null}

      {errorMessage ? (
        <p id="analytics-range-error" role="alert" className="text-[11px] font-medium text-destructive">
          {errorMessage} — showing the last valid range.
        </p>
      ) : null}
    </div>
  );
}

"use client";

import { CalendarIcon, FilterXIcon } from "lucide-react";
import { SearchInput } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { cn } from "@/lib/utils";
import type { OrderFilterValues } from "../types/order.types";
import { EMPTY_ORDER_FILTERS, hasActiveOrderFilters } from "../utils/order-query";
import { ORDER_SEARCH_MAX } from "../schemas/order.schema";

const dateInputClass =
  "h-9 min-w-0 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 aria-invalid:border-destructive";

export function OrderFilters({
  value,
  onChange,
  errors = {},
}: {
  value: OrderFilterValues;
  onChange: (next: OrderFilterValues) => void;
  errors?: Partial<Record<keyof OrderFilterValues, string>>;
}) {
  function update<K extends keyof OrderFilterValues>(key: K, next: OrderFilterValues[K]) {
    onChange({ ...value, [key]: next });
  }

  const dateError = errors.to ?? errors.from;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchInput
          value={value.search}
          onChange={(next) => update("search", next)}
          placeholder="Search by order number, customer name or phone"
          maxLength={ORDER_SEARCH_MAX}
          wrapperClassName="w-full lg:max-w-md"
        />

        <div className="flex flex-wrap items-center gap-2 sm:gap-3" role="group" aria-label="Placed date range">
          <CalendarIcon className="hidden size-3.5 text-muted-foreground sm:block" aria-hidden="true" />
          <label className="flex items-center gap-2">
            <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">From</span>
            <input
              type="date"
              value={value.from}
              max={value.to || undefined}
              onChange={(e) => update("from", e.target.value)}
              aria-invalid={errors.from ? true : undefined}
              className={dateInputClass}
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">To</span>
            <input
              type="date"
              value={value.to}
              min={value.from || undefined}
              onChange={(e) => update("to", e.target.value)}
              aria-invalid={errors.to ? true : undefined}
              aria-describedby={dateError ? "order-date-error" : undefined}
              className={dateInputClass}
            />
          </label>

          {hasActiveOrderFilters(value) ? (
            <BrandButton
              variant="ghost"
              size="sm"
              onClick={() => onChange(EMPTY_ORDER_FILTERS)}
              leftIcon={<FilterXIcon className="size-3.5" />}
            >
              Clear
            </BrandButton>
          ) : null}
        </div>
      </div>

      <p
        id="order-date-error"
        role={dateError || errors.search ? "alert" : undefined}
        className={cn("text-[11px] font-medium text-destructive lg:text-right", !(dateError || errors.search) && "sr-only")}
      >
        {dateError ?? errors.search ?? ""}
      </p>
    </div>
  );
}

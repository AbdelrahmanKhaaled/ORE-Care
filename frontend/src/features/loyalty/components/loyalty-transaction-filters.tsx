"use client";

import { FilterXIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { LOYALTY_SEARCH_MAX, LOYALTY_TYPES } from "../schemas/loyalty.schema";
import type { LoyaltyTransactionFilterValues } from "../types/loyalty.types";
import { EMPTY_LOYALTY_FILTERS, LOYALTY_TYPE_LABEL, hasActiveLoyaltyFilters } from "../utils/loyalty-format";

const dateInputClass =
  "h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-destructive/20";

export interface LoyaltyFilterErrors {
  search?: string;
  range?: string;
}

export function LoyaltyTransactionFilters({
  value,
  today,
  errors,
  onChange,
  showSearch = true,
}: {
  value: LoyaltyTransactionFilterValues;
  today: string;
  errors: LoyaltyFilterErrors;
  onChange: (next: LoyaltyTransactionFilterValues) => void;
  /** Off on a customer's page, where the ledger is already scoped to them. */
  showSearch?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xs sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          {showSearch ? (
            <SearchInput
              value={value.search}
              onChange={(search) => onChange({ ...value, search })}
              placeholder="Search customer, phone or order number"
              maxLength={LOYALTY_SEARCH_MAX}
              aria-label="Search points transactions"
              aria-invalid={errors.search ? true : undefined}
              aria-describedby={errors.search ? "loyalty-search-error" : undefined}
              wrapperClassName="w-full sm:w-72"
            />
          ) : null}

          <FilterSelect
            label="Type"
            value={value.type}
            onChange={(event) =>
              onChange({ ...value, type: event.target.value as LoyaltyTransactionFilterValues["type"] })
            }
            aria-label="Filter by type"
          >
            <option value="">All types</option>
            {LOYALTY_TYPES.map((type) => (
              <option key={type} value={type}>
                {LOYALTY_TYPE_LABEL[type]}
              </option>
            ))}
          </FilterSelect>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">From</span>
            <input
              type="date"
              value={value.from}
              max={value.to || today}
              onChange={(event) => onChange({ ...value, from: event.target.value })}
              aria-invalid={errors.range ? true : undefined}
              aria-describedby={errors.range ? "loyalty-range-error" : undefined}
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
              aria-invalid={errors.range ? true : undefined}
              aria-describedby={errors.range ? "loyalty-range-error" : undefined}
              className={dateInputClass}
            />
          </label>
        </div>

        {hasActiveLoyaltyFilters(value) ? (
          <BrandButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(EMPTY_LOYALTY_FILTERS)}
            leftIcon={<FilterXIcon className="size-3.5" />}
          >
            Clear filters
          </BrandButton>
        ) : null}
      </div>

      {errors.search ? (
        <p id="loyalty-search-error" role="alert" className="text-[11px] font-medium text-destructive">
          {errors.search}
        </p>
      ) : null}
      {errors.range ? (
        <p id="loyalty-range-error" role="alert" className="text-[11px] font-medium text-destructive">
          {errors.range} — showing results for the last valid filters.
        </p>
      ) : null}
      <p className="text-[11px] text-muted-foreground">Dates are whole days in UTC.</p>
    </div>
  );
}

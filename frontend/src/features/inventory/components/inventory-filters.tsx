"use client";

import { FilterXIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchInput } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { cn } from "@/lib/utils";
import { INVENTORY_SEARCH_MAX } from "../schemas/inventory.schema";
import type { InventoryFilterValues, InventoryStockFilter } from "../types/inventory.types";
import { EMPTY_INVENTORY_FILTERS, STOCK_FILTER_TABS, hasActiveInventoryFilters } from "../utils/inventory-stock";

const TAB_DOT: Record<InventoryStockFilter, string> = {
  all: "bg-primary",
  low: "bg-amber-500",
  out: "bg-rose-500",
};

export function InventoryFilters({
  value,
  onChange,
  counts,
  isCountLoading,
  error,
}: {
  value: InventoryFilterValues;
  onChange: (next: InventoryFilterValues) => void;
  counts?: Partial<Record<InventoryStockFilter, number>>;
  isCountLoading?: boolean;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Filter by stock level"
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]"
        >
          {STOCK_FILTER_TABS.map((tab) => {
            const isActive = value.stock === tab.value;
            const count = counts?.[tab.value];
            return (
              <button
                key={tab.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => onChange({ ...value, stock: tab.value })}
                className={cn(
                  "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive
                    ? "border-primary bg-primary font-semibold text-primary-foreground shadow-xs"
                    : "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("size-1.5 rounded-full", isActive ? "bg-primary-foreground" : TAB_DOT[tab.value])}
                />
                <span>{tab.label}</span>
                {isCountLoading ? (
                  <Skeleton className={cn("h-4 w-5 rounded-full", isActive && "bg-white/25")} />
                ) : count !== undefined ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                      isActive ? "bg-white/20 text-primary-foreground" : "bg-muted text-foreground"
                    )}
                  >
                    {count.toLocaleString()}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 lg:w-full lg:max-w-md">
          <SearchInput
            value={value.search}
            onChange={(search) => onChange({ ...value, search })}
            placeholder="Search by name, SKU or barcode"
            maxLength={INVENTORY_SEARCH_MAX}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "inventory-search-error" : undefined}
            wrapperClassName="w-full"
          />
          {hasActiveInventoryFilters(value) ? (
            <BrandButton
              variant="ghost"
              size="sm"
              onClick={() => onChange(EMPTY_INVENTORY_FILTERS)}
              leftIcon={<FilterXIcon className="size-3.5" />}
            >
              Clear
            </BrandButton>
          ) : null}
        </div>
      </div>

      {error ? (
        <p id="inventory-search-error" role="alert" className="text-[11px] font-medium text-destructive lg:text-right">
          {error}
        </p>
      ) : null}
    </div>
  );
}

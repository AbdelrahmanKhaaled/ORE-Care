"use client";

import { FilterXIcon } from "lucide-react";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import type { BrandFilterValues, BrandStatusFilter } from "../types/brand.types";

export const EMPTY_BRAND_FILTERS: BrandFilterValues = { search: "", status: "" };

export function BrandFilters({
  value,
  onChange,
}: {
  value: BrandFilterValues;
  onChange: (next: BrandFilterValues) => void;
}) {
  const hasFilters = Boolean(value.search || value.status);

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <SearchInput
        value={value.search}
        onChange={(search) => onChange({ ...value, search })}
        placeholder="Search brands by name or slug"
        wrapperClassName="w-full sm:max-w-sm"
      />
      <div className="flex items-center gap-2">
        <FilterSelect
          label="Status"
          value={value.status}
          onChange={(e) => onChange({ ...value, status: e.target.value as BrandStatusFilter })}
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </FilterSelect>
        {hasFilters ? (
          <BrandButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(EMPTY_BRAND_FILTERS)}
            leftIcon={<FilterXIcon className="size-3.5" />}
          >
            Clear
          </BrandButton>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { FilterXIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { COUPON_SEARCH_MAX, COUPON_STATUSES, COUPON_TYPES } from "../schemas/coupon.schema";
import type { CouponFilterValues } from "../types/coupon.types";
import { COUPON_STATUS_LABEL, COUPON_TYPE_LABEL, EMPTY_COUPON_FILTERS, hasActiveFilters } from "../utils/coupon-format";

export function CouponFilters({
  value,
  onChange,
}: {
  value: CouponFilterValues;
  onChange: (next: CouponFilterValues) => void;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <SearchInput
        value={value.search}
        onChange={(search) => onChange({ ...value, search })}
        placeholder="Search by code"
        maxLength={COUPON_SEARCH_MAX}
        aria-label="Search coupons by code"
        wrapperClassName="w-full sm:max-w-sm"
      />
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect
          label="Type"
          value={value.type}
          onChange={(event) => onChange({ ...value, type: event.target.value as CouponFilterValues["type"] })}
          aria-label="Filter by type"
        >
          <option value="">All types</option>
          {COUPON_TYPES.map((type) => (
            <option key={type} value={type}>
              {COUPON_TYPE_LABEL[type]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          label="Status"
          value={value.status}
          onChange={(event) => onChange({ ...value, status: event.target.value as CouponFilterValues["status"] })}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {COUPON_STATUSES.map((status) => (
            <option key={status} value={status}>
              {COUPON_STATUS_LABEL[status]}
            </option>
          ))}
        </FilterSelect>
        {hasActiveFilters(value) ? (
          <BrandButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(EMPTY_COUPON_FILTERS)}
            leftIcon={<FilterXIcon className="size-3.5" />}
          >
            Clear
          </BrandButton>
        ) : null}
      </div>
    </div>
  );
}

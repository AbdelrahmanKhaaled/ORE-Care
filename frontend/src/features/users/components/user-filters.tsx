"use client";

import { FilterXIcon } from "lucide-react";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { BrandButton } from "@/design-system/components/buttons";
import { STAFF_ROLE_FILTERS, USER_SEARCH_MAX, USER_STATUSES } from "../schemas/user.schema";
import type { UserFilterValues, UserRoleFilter, UserStatus, UserTab } from "../types/user.types";
import { ROLE_FILTER_LABEL, STATUS_LABEL } from "../utils/user-format";
import { emptyFiltersFor, hasActiveUserFilters } from "../utils/user-status";

export function UserFilters({
  tab,
  value,
  onChange,
  error,
}: {
  tab: UserTab;
  value: UserFilterValues;
  onChange: (next: UserFilterValues) => void;
  error?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchInput
          value={value.search}
          onChange={(search) => onChange({ ...value, search })}
          placeholder="Search by name, email or phone"
          maxLength={USER_SEARCH_MAX}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "user-search-error" : undefined}
          wrapperClassName="w-full lg:max-w-md"
        />

        <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap sm:gap-3">
          {tab === "admins" ? (
            <FilterSelect
              label="Role"
              value={value.role}
              onChange={(e) => onChange({ ...value, role: e.target.value as UserRoleFilter })}
              wrapperClassName="min-w-0"
              className="w-full sm:w-auto"
            >
              {STAFF_ROLE_FILTERS.map((role) => (
                <option key={role} value={role}>
                  {ROLE_FILTER_LABEL[role]}
                </option>
              ))}
            </FilterSelect>
          ) : null}

          <FilterSelect
            label="Status"
            value={value.status}
            onChange={(e) => onChange({ ...value, status: e.target.value as UserStatus | "" })}
            wrapperClassName="min-w-0"
            className="w-full sm:w-auto"
          >
            <option value="">All statuses</option>
            {USER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </FilterSelect>

          {hasActiveUserFilters(value) ? (
            <BrandButton
              variant="ghost"
              size="sm"
              onClick={() => onChange(emptyFiltersFor(tab))}
              leftIcon={<FilterXIcon className="size-3.5" />}
              className="col-span-2 sm:col-span-1"
            >
              Reset
            </BrandButton>
          ) : null}
        </div>
      </div>

      {error ? (
        <p id="user-search-error" role="alert" className="text-[11px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

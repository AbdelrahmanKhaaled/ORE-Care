"use client";

import { FilterXIcon, UserIcon, XIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { AUDIT_SEARCH_MAX } from "../schemas/audit-log.schema";
import type { ActorFilterLabel, AuditFilterValues } from "../types/audit-log.types";
import {
  AUDIT_MODULES,
  EMPTY_AUDIT_FILTERS,
  actionsForModule,
  auditActionLabel,
  auditModuleLabel,
  hasActiveAuditFilters,
} from "../utils/audit-log-format";

const dateInputClass =
  "h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 aria-invalid:border-destructive aria-invalid:ring-destructive/20";

export interface AuditFilterErrors {
  search?: string;
  range?: string;
}

export function AuditLogFilters({
  value,
  actorLabel,
  today,
  errors,
  onChange,
}: {
  value: AuditFilterValues;
  actorLabel: ActorFilterLabel | null;
  today: string;
  errors: AuditFilterErrors;
  onChange: (next: AuditFilterValues) => void;
}) {
  const actions = actionsForModule(value.module);

  function changeModule(module: string) {
    const keepAction = !module || actionsForModule(module).includes(value.action);
    onChange({ ...value, module, action: keepAction ? value.action : "" });
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-xs sm:p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <SearchInput
          value={value.search}
          onChange={(search) => onChange({ ...value, search })}
          placeholder="Search action, module, entity or admin"
          maxLength={AUDIT_SEARCH_MAX}
          aria-label="Search audit logs"
          aria-invalid={errors.search ? true : undefined}
          aria-describedby={errors.search ? "audit-search-error" : undefined}
          wrapperClassName="w-full lg:max-w-md"
        />

        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect
            label="Module"
            value={value.module}
            onChange={(event) => changeModule(event.target.value)}
            aria-label="Filter by module"
          >
            <option value="">All modules</option>
            {AUDIT_MODULES.map((module) => (
              <option key={module} value={module}>
                {auditModuleLabel(module)}
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            label="Action"
            value={value.action}
            onChange={(event) => onChange({ ...value, action: event.target.value })}
            aria-label="Filter by action"
            className="max-w-[200px]"
          >
            <option value="">All actions</option>
            {actions.map((action) => (
              <option key={action} value={action}>
                {auditActionLabel(action)}
              </option>
            ))}
          </FilterSelect>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">From</span>
            <input
              type="date"
              value={value.from}
              max={value.to || today}
              onChange={(event) => onChange({ ...value, from: event.target.value })}
              aria-invalid={errors.range ? true : undefined}
              aria-describedby={errors.range ? "audit-range-error" : undefined}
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
              aria-describedby={errors.range ? "audit-range-error" : undefined}
              className={dateInputClass}
            />
          </label>

          {value.actor ? (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 pl-3 pr-1 text-xs font-medium text-foreground">
              <UserIcon className="size-3.5 text-primary" aria-hidden="true" />
              {actorLabel?.fullName ?? "Selected admin"}
              <button
                type="button"
                onClick={() => onChange({ ...value, actor: "" })}
                aria-label="Clear admin filter"
                className="rounded-md p-1 text-muted-foreground hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon className="size-3.5" aria-hidden="true" />
              </button>
            </span>
          ) : null}
        </div>

        {hasActiveAuditFilters(value) ? (
          <BrandButton
            variant="ghost"
            size="sm"
            onClick={() => onChange(EMPTY_AUDIT_FILTERS)}
            leftIcon={<FilterXIcon className="size-3.5" />}
          >
            Clear filters
          </BrandButton>
        ) : null}
      </div>

      {errors.search ? (
        <p id="audit-search-error" role="alert" className="text-[11px] font-medium text-destructive">
          {errors.search}
        </p>
      ) : null}
      {errors.range ? (
        <p id="audit-range-error" role="alert" className="text-[11px] font-medium text-destructive">
          {errors.range} — showing results for the last valid filters.
        </p>
      ) : null}
      <p className="text-[11px] text-muted-foreground">Dates are whole days in UTC.</p>
    </div>
  );
}

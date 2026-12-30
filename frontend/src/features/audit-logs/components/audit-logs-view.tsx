"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { ApiErrorState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { AuditLogListQuery } from "@/services/api/audit.api";
import { useAuditLogs } from "../hooks/use-audit-logs";
import { auditFiltersSchema } from "../schemas/audit-log.schema";
import type { ActorFilterLabel, AuditFilterValues, AuditLogItem } from "../types/audit-log.types";
import { EMPTY_AUDIT_FILTERS, hasActiveAuditFilters, toAuditQuery } from "../utils/audit-log-format";
import { AuditLogDetailSheet } from "./audit-log-detail-sheet";
import { AuditLogFilters, type AuditFilterErrors } from "./audit-log-filters";
import { AuditLogsAccessGate } from "./audit-logs-access-gate";
import { AuditLogsTable } from "./audit-logs-table";

const PAGE_SIZE = 20;

/** `area` shows only what belongs to one part of the dashboard. */
export function AuditLogsView({ area }: { area?: AuditLogListQuery["area"] } = {}) {
  return (
    <AuditLogsAccessGate>
      <AuditLogsExplorer area={area} />
    </AuditLogsAccessGate>
  );
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function AuditLogsExplorer({ area }: { area?: AuditLogListQuery["area"] }) {
  const [filters, setFilters] = React.useState<AuditFilterValues>(EMPTY_AUDIT_FILTERS);
  const [applied, setApplied] = React.useState<AuditFilterValues>(EMPTY_AUDIT_FILTERS);
  const [actorLabel, setActorLabel] = React.useState<ActorFilterLabel | null>(null);
  const [page, setPage] = React.useState(1);
  const [selected, setSelected] = React.useState<AuditLogItem | null>(null);
  const [today] = React.useState(todayUtc);

  const validation = auditFiltersSchema.safeParse(filters);
  const errors: AuditFilterErrors = {};
  if (!validation.success) {
    for (const issue of validation.error.issues) {
      if (issue.path[0] === "search") errors.search ??= issue.message;
      else errors.range ??= issue.message;
    }
  }

  // Keep querying with the last valid filters while the admin fixes an invalid one.
  if (validation.success && JSON.stringify(validation.data) !== JSON.stringify(applied)) {
    setApplied(validation.data);
  }

  const debouncedSearch = useDebouncedValue(applied.search);

  const query = React.useMemo<AuditLogListQuery>(
    () => ({
      page,
      limit: PAGE_SIZE,
      ...(area && { area }),
      ...toAuditQuery(
        { module: applied.module, action: applied.action, actor: applied.actor, from: applied.from, to: applied.to },
        debouncedSearch
      ),
    }),
    [area, page, debouncedSearch, applied.module, applied.action, applied.actor, applied.from, applied.to]
  );

  const { data, isPending, error, refetch, isFetching, isPlaceholderData } = useAuditLogs(query);
  const hasFilters = hasActiveAuditFilters(filters);

  function handleFiltersChange(next: AuditFilterValues) {
    setFilters(next);
    if (!next.actor) setActorLabel(null);
    setPage(1);
  }

  function filterByActor(actor: NonNullable<AuditLogItem["actor"]>) {
    setActorLabel({ id: actor.id, fullName: actor.fullName });
    handleFiltersChange({ ...filters, actor: actor.id });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Security"
        title={area ? "Skin Intelligence history" : "Audit Logs"}
        description={area ? "Who changed product data, rules, questions, routines, recommendations and settings, and when." : "A read-only trail of administrative actions: who changed what, and when."}
        actions={
          <BrandButton
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            isLoading={isFetching && !isPending}
            leftIcon={<RotateCwIcon className="size-3.5" />}
          >
            Refresh
          </BrandButton>
        }
      />

      <AuditLogFilters
        value={filters}
        actorLabel={actorLabel}
        today={today}
        errors={errors}
        onChange={handleFiltersChange}
      />

      {error && !data ? (
        <ApiErrorState error={error} resource="audit logs" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <AuditLogsTable
          logs={data?.items ?? []}
          isLoading={isPending}
          isRefreshing={isPlaceholderData}
          currentPage={data?.pagination.page ?? 1}
          totalPages={data?.pagination.totalPages ?? 1}
          totalItems={data?.pagination.total ?? 0}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
          onOpen={setSelected}
          onFilterActor={filterByActor}
          activeActorId={applied.actor}
          emptyTitle={hasFilters ? "No matching audit entries" : "No audit entries yet"}
          emptyDescription={
            hasFilters
              ? "No recorded actions match these filters. Try widening the date range or clearing filters."
              : "Admin actions such as product edits, order updates and permission changes will appear here."
          }
          emptyAction={
            hasFilters ? (
              <BrandButton variant="outline" size="sm" onClick={() => handleFiltersChange(EMPTY_AUDIT_FILTERS)}>
                Clear filters
              </BrandButton>
            ) : undefined
          }
        />
      )}

      <AuditLogDetailSheet logId={selected?.id ?? null} initial={selected ?? undefined} onClose={() => setSelected(null)} />
    </div>
  );
}

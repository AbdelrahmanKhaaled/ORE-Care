"use client";

import * as React from "react";
import { RotateCwIcon, ShieldAlertIcon, StoreIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { StatusBadge } from "@/design-system/components/badges";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import {
  DataTableContainer,
  TableEmptyState,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { formatDateTime } from "@/lib/format";
import type { AdminBranch } from "@/types/admin";
import { useBranches } from "../hooks/use-branches";

const COLUMN_COUNT = 6;

type ActiveFilter = "" | "active" | "inactive";

function matches(branch: AdminBranch, term: string): boolean {
  if (!term) return true;
  return [branch.name, branch.nameAr, branch.nameEn, branch.code, branch.erpExternalId, branch.city, branch.district]
    .filter(Boolean)
    .some((value) => value!.toLowerCase().includes(term));
}

export function BranchesView() {
  return (
    <Can
      permission="branches.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to branches"
          description="Branches are visible to admins with the orders or inventory view permission."
        />
      }
    >
      <BranchesList />
    </Can>
  );
}

function BranchesList() {
  const { data, isPending, error, refetch, isFetching } = useBranches();
  const [search, setSearch] = React.useState("");
  const [active, setActive] = React.useState<ActiveFilter>("");
  const term = search.trim().toLowerCase();

  const branches = (data ?? []).filter(
    (branch) => matches(branch, term) && (active === "" || branch.isActive === (active === "active"))
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="Branches"
        description="Store branches imported from INBUCO. They are used for pickup orders and per-branch stock."
        actions={
          <>
            <ErpSyncIndicator />
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
              isLoading={isFetching && !isPending}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
          </>
        }
      />

      <ManagedByInbucoNotice />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by name, code, ERP id or city"
          wrapperClassName="w-full sm:max-w-sm"
        />
        <FilterSelect label="Status" value={active} onChange={(e) => setActive(e.target.value as ActiveFilter)}>
          <option value="">All branches</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </FilterSelect>
      </div>

      {error && !data ? (
        <ApiErrorState error={error} resource="branches" onRetry={() => void refetch()} isRetrying={isFetching} />
      ) : (
        <DataTableContainer label="Branches">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col" className="p-4">Branch</th>
                <th scope="col" className="p-4">Code · ERP id</th>
                <th scope="col" className="p-4">Location</th>
                <th scope="col" className="p-4">Phone</th>
                <th scope="col" className="p-4">Status</th>
                <th scope="col" className="p-4">ERP synced</th>
              </tr>
            </thead>
            {isPending ? (
              <TableSkeletonRows cols={COLUMN_COUNT} rows={4} />
            ) : branches.length === 0 ? (
              <TableStateRow colSpan={COLUMN_COUNT}>
                <TableEmptyState
                  icon={StoreIcon}
                  title={term || active ? "No matching branches" : "No branches yet"}
                  description={term || active ? "Try a different search or status." : "Branches appear after a full ERP synchronisation."}
                />
              </TableStateRow>
            ) : (
              <tbody className="divide-y divide-border/60">
                {branches.map((branch) => (
                  <tr key={branch.id} className="transition-colors hover:bg-primary/[0.03]">
                    <td className="p-4">
                      <span className="flex items-center gap-2 font-semibold text-foreground">
                        {branch.name}
                        {branch.isDefault ? (
                          <StatusBadge variant="admin" dot={false} className="px-1.5 text-[10px]">
                            Default
                          </StatusBadge>
                        ) : null}
                      </span>
                      {branch.nameAr && branch.nameAr !== branch.name ? (
                        <span dir="rtl" className="block text-[11px] text-muted-foreground">
                          {branch.nameAr}
                        </span>
                      ) : null}
                    </td>
                    <td className="p-4 font-mono text-[11px] text-foreground">
                      {branch.code ?? "—"}
                      <span className="block text-muted-foreground">{branch.erpExternalId}</span>
                    </td>
                    <td className="max-w-[280px] p-4 text-muted-foreground">
                      {[branch.address, branch.district, branch.city].filter(Boolean).join(", ") || "—"}
                    </td>
                    <td className="whitespace-nowrap p-4 text-muted-foreground">{branch.phone ?? "—"}</td>
                    <td className="p-4">
                      <StatusBadge variant={branch.isActive ? "active" : "archived"}>
                        {branch.isActive ? "Active" : "Inactive"}
                      </StatusBadge>
                    </td>
                    <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDateTime(branch.erpSyncedAt)}</td>
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </DataTableContainer>
      )}
    </div>
  );
}

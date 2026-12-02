"use client";

import * as React from "react";
import {
  AlertTriangleIcon,
  BoxesIcon,
  CheckCircle2Icon,
  DatabaseZapIcon,
  HistoryIcon,
  Loader2Icon,
  PackageIcon,
  RefreshCwIcon,
  RotateCwIcon,
  ShieldAlertIcon,
  XCircleIcon,
} from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can } from "@/components/shared/can";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ApiErrorState, EmptyState } from "@/components/ui/errors";
import { BrandButton } from "@/design-system/components/buttons";
import { StatusBadge, type StatusBadgeProps } from "@/design-system/components/badges";
import { CardHeading, MetricCard, SurfaceCard } from "@/design-system/components/cards";
import {
  DataTableContainer,
  TableEmptyState,
  TableSkeletonRows,
  TableStateRow,
  tableHeadClass,
} from "@/design-system/components/tables";
import { formatDateTime } from "@/lib/format";
import type { ErpSyncRun, ErpSyncStatus, ErpSyncType } from "@/types/admin";
import { useErpRuns, useErpStatus, useRefreshCatalogWhenSyncEnds, useStartErpSync } from "../hooks/use-erp-sync";
import {
  SYNC_STATUS_LABEL,
  SYNC_TYPE_DESCRIPTION,
  SYNC_TYPE_LABEL,
  runDuration,
  summaryGroups,
  summaryWarnings,
} from "../utils/erp-sync";

type BadgeVariant = NonNullable<StatusBadgeProps["variant"]>;

const STATUS_VARIANT: Record<ErpSyncStatus, BadgeVariant> = {
  RUNNING: "confirmed",
  SUCCESS: "delivered",
  FAILED: "cancelled",
};

export function SyncStatusBadge({ status }: { status: ErpSyncStatus }) {
  return (
    <StatusBadge variant={STATUS_VARIANT[status]} className="whitespace-nowrap">
      {status === "RUNNING" ? <Loader2Icon className="size-3 animate-spin" aria-hidden="true" /> : null}
      {SYNC_STATUS_LABEL[status]}
    </StatusBadge>
  );
}

export function ErpSyncView() {
  return (
    <Can
      permission="erp.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to ERP synchronisation"
          description="Ask a super admin to grant the View ERP Sync permission to your account."
        />
      }
    >
      <ErpSyncPage />
    </Can>
  );
}

const SYNC_ACTIONS: ErpSyncType[] = ["FULL", "INCREMENTAL", "STOCK"];

function ErpSyncPage() {
  const status = useErpStatus();
  const isRunning = status.data?.isRunning ?? false;
  const runs = useErpRuns(isRunning);
  const start = useStartErpSync();
  const [confirmingFull, setConfirmingFull] = React.useState(false);
  useRefreshCatalogWhenSyncEnds(status.data?.isRunning);

  function trigger(type: ErpSyncType) {
    if (type === "FULL") {
      setConfirmingFull(true);
      return;
    }
    start.mutate(type);
  }

  const busy = isRunning || start.isPending;
  const data = status.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog"
        title="ERP Sync"
        description="INBUCO is the source of truth for products, categories, brands, branches and stock. Review synchronisation runs and start one manually."
        actions={
          <>
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => {
                void status.refetch();
                void runs.refetch();
              }}
              isLoading={(status.isFetching && !status.isPending) || (runs.isFetching && !runs.isPending)}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
            <Can permission="erp.sync">
              {SYNC_ACTIONS.map((type) => (
                <BrandButton
                  key={type}
                  variant={type === "FULL" ? "primary" : "outline"}
                  size="sm"
                  disabled={busy || status.isPending}
                  isLoading={start.isPending && start.variables === type}
                  onClick={() => trigger(type)}
                  title={SYNC_TYPE_DESCRIPTION[type]}
                  leftIcon={<RefreshCwIcon className="size-3.5" />}
                >
                  {SYNC_TYPE_LABEL[type]} sync
                </BrandButton>
              ))}
            </Can>
          </>
        }
      />

      {status.error && !data ? (
        <ApiErrorState
          error={status.error}
          resource="the ERP status"
          onRetry={() => void status.refetch()}
          isRetrying={status.isFetching}
        />
      ) : (
        <>
          <div aria-live="polite">
            {isRunning ? (
              <div
                role="status"
                className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200"
              >
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                <span>
                  <span className="font-semibold">Synchronisation in progress.</span>{" "}
                  {data?.lastRun?.status === "RUNNING"
                    ? `${SYNC_TYPE_LABEL[data.lastRun.type]} run started ${formatDateTime(data.lastRun.startedAt)}. `
                    : null}
                  This page refreshes automatically.
                </span>
              </div>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Last successful sync"
              icon={CheckCircle2Icon}
              accent="brand"
              isLoading={status.isPending}
              value={
                data?.lastSuccessfulRun
                  ? formatDateTime(data.lastSuccessfulRun.finishedAt ?? data.lastSuccessfulRun.startedAt)
                  : "Never"
              }
              hint={data?.lastSuccessfulRun ? `${SYNC_TYPE_LABEL[data.lastSuccessfulRun.type]} run` : "No run has succeeded yet"}
            />
            <MetricCard
              label="Last failure"
              icon={AlertTriangleIcon}
              accent="amber"
              isLoading={status.isPending}
              value={data?.lastFailedRun ? formatDateTime(data.lastFailedRun.startedAt) : "None"}
              hint={data?.lastFailedRun ? `${SYNC_TYPE_LABEL[data.lastFailedRun.type]} run` : "No failed run recorded"}
            />
            <MetricCard
              label="Products"
              icon={PackageIcon}
              accent="violet"
              isLoading={status.isPending}
              value={data ? `${data.counts.activeProducts.toLocaleString()} / ${data.counts.products.toLocaleString()}` : undefined}
              hint="Active / total synchronised products"
            />
            <MetricCard
              label="Categories · Branches"
              icon={BoxesIcon}
              accent="slate"
              isLoading={status.isPending}
              value={data ? `${data.counts.categories.toLocaleString()} · ${data.counts.activeBranches.toLocaleString()}` : undefined}
              hint="ERP categories · active branches"
            />
          </div>

          {data?.lastFailedRun?.error ? (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <XCircleIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-semibold">
                  Last failure · {SYNC_TYPE_LABEL[data.lastFailedRun.type]} run on {formatDateTime(data.lastFailedRun.startedAt)}
                </span>
                <span className="break-words">{data.lastFailedRun.error}</span>
              </div>
            </div>
          ) : null}

          {data ? (
            <SurfaceCard>
              <CardHeading icon={DatabaseZapIcon} title="INBUCO store" description="Store settings and products checkpoint from the last import." />
              {data.store ? (
                <dl className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <Fact label="Store" value={`${data.store.name} (${data.store.erpExternalId})`} />
                  <Fact label="Currency" value={`${data.store.currency} · ${data.store.pricesIncludeVat ? "prices include VAT" : "prices exclude VAT"}`} />
                  <Fact label="Store synced" value={formatDateTime(data.store.syncedAt)} />
                  <Fact
                    label="Products checkpoint"
                    value={data.checkpoint ? `${data.checkpoint.value} (${formatDateTime(data.checkpoint.updatedAt)})` : "None — next incremental imports everything"}
                  />
                </dl>
              ) : (
                <p className="mt-4 text-xs text-muted-foreground">No store has been imported yet. Run a full synchronisation first.</p>
              )}
            </SurfaceCard>
          ) : null}
        </>
      )}

      <RunsTable runs={runs.data} isLoading={runs.isPending} error={runs.error} onRetry={() => void runs.refetch()} isRetrying={runs.isFetching} />

      <ConfirmDialog
        open={confirmingFull}
        onOpenChange={setConfirmingFull}
        title="Start a full synchronisation?"
        description={`${SYNC_TYPE_DESCRIPTION.FULL} Products missing from INBUCO are archived.`}
        confirmLabel="Start full sync"
        pending={start.isPending}
        onConfirm={() => start.mutate("FULL", { onSettled: () => setConfirmingFull(false) })}
      />
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/70 bg-muted/20 p-3">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="break-words font-semibold text-foreground">{value}</dd>
    </div>
  );
}

const RUN_COLUMNS = 5;

function RunsTable({
  runs,
  isLoading,
  error,
  onRetry,
  isRetrying,
}: {
  runs: ErpSyncRun[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  isRetrying: boolean;
}) {
  return (
    <section className="flex flex-col gap-4" aria-label="Recent synchronisation runs">
      <CardHeading
        icon={HistoryIcon}
        tone="violet"
        title="Recent runs"
        description="Newest first, with the counters and warnings each run recorded"
        className="border-b-0 pb-0"
      />
      {error && !runs ? (
        <ApiErrorState error={error} resource="synchronisation runs" onRetry={onRetry} isRetrying={isRetrying} />
      ) : (
        <DataTableContainer label="Synchronisation runs">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className={tableHeadClass}>
              <tr>
                <th scope="col" className="p-4">Run</th>
                <th scope="col" className="p-4">Status</th>
                <th scope="col" className="p-4">Started</th>
                <th scope="col" className="p-4">Duration</th>
                <th scope="col" className="p-4">Results</th>
              </tr>
            </thead>
            {isLoading ? (
              <TableSkeletonRows cols={RUN_COLUMNS} rows={4} />
            ) : !runs || runs.length === 0 ? (
              <TableStateRow colSpan={RUN_COLUMNS}>
                <TableEmptyState icon={HistoryIcon} title="No synchronisation yet" description="Runs appear here once a synchronisation is started." />
              </TableStateRow>
            ) : (
              <tbody className="divide-y divide-border/60">
                {runs.map((run) => (
                  <RunRow key={run.id} run={run} />
                ))}
              </tbody>
            )}
          </table>
        </DataTableContainer>
      )}
    </section>
  );
}

function RunRow({ run }: { run: ErpSyncRun }) {
  const groups = summaryGroups(run.summary);
  const warnings = summaryWarnings(run.summary);
  return (
    <tr className="align-top transition-colors hover:bg-primary/[0.03]">
      <td className="whitespace-nowrap p-4">
        <span className="font-semibold text-foreground">{SYNC_TYPE_LABEL[run.type]}</span>
        <span className="block font-mono text-[10px] text-muted-foreground">{run.id.slice(0, 8)}</span>
      </td>
      <td className="p-4">
        <SyncStatusBadge status={run.status} />
      </td>
      <td className="whitespace-nowrap p-4 text-muted-foreground">{formatDateTime(run.startedAt)}</td>
      <td className="whitespace-nowrap p-4 tabular-nums text-muted-foreground">{runDuration(run) ?? (run.status === "RUNNING" ? "In progress" : "—")}</td>
      <td className="p-4">
        <div className="flex flex-col gap-2">
          {run.error ? <p className="break-words font-medium text-rose-700 dark:text-rose-400">{run.error}</p> : null}
          {groups.length > 0 ? (
            <dl className="flex flex-col gap-1.5">
              {groups.map((group) => (
                <div key={group.key} className="flex flex-wrap items-baseline gap-1.5">
                  <dt className="w-20 shrink-0 font-semibold text-foreground">{group.label}</dt>
                  <dd className="flex flex-wrap gap-1">
                    {group.counters.map((counter) => (
                      <span
                        key={counter.key}
                        className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground"
                      >
                        {counter.label}: <span className="font-semibold tabular-nums">{counter.value.toLocaleString()}</span>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          ) : !run.error ? (
            <span className="text-muted-foreground">{run.status === "RUNNING" ? "Waiting for results…" : "No changes recorded"}</span>
          ) : null}
          {warnings.length > 0 ? (
            <details className="text-amber-800 dark:text-amber-300">
              <summary className="cursor-pointer font-medium">
                {warnings.length} {warnings.length === 1 ? "warning" : "warnings"}
              </summary>
              <ul className="mt-1 list-disc ps-5">
                {warnings.map((warning, index) => (
                  <li key={`${index}-${warning}`} className="break-words">
                    {warning}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

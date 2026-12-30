"use client";

import * as React from "react";
import { RotateCwIcon } from "lucide-react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect } from "@/design-system/components/inputs";
import { FormAlert, Pager } from "@/features/product-intelligence/components/shared";
import { errorText } from "@/features/product-intelligence/utils/state";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { refreshRecommendations } from "@/services/api/recommendations.api";
import { getIntelligenceHealth, getIntelligenceJobs, retryIntelligenceJob } from "@/services/api/skin-intelligence.api";
import type { IntelligenceHealth, JobStatus, OwnJobType } from "@/types/skin-intelligence";
import { DataTable, Loaded, Page, Panel, useIntelligenceCopy } from "./shared";

const keys = adminKeys.skinIntelligence;
const EVERY_MS = 30_000;

export function HealthView() {
  const { copy } = useIntelligenceCopy();
  const query = useQuery({ queryKey: keys.health(), queryFn: getIntelligenceHealth, refetchInterval: EVERY_MS });
  const actions = <BrandButton variant="outline" size="sm" isLoading={query.isFetching && !query.isPending} onClick={() => query.refetch()} leftIcon={<RotateCwIcon className="size-3.5" aria-hidden="true" />}>{copy.common.refresh}</BrandButton>;
  return (
    <Page title={copy.health.title} description={copy.health.description} actions={actions}>
      <Loaded query={query}>{(health) => <Health health={health} />}</Loaded>
      <Jobs />
    </Page>
  );
}

function Health({ health }: { health: IntelligenceHealth }) {
  const { copy, t, locale, when, number } = useIntelligenceCopy();
  const text = copy.health;
  const canManage = useCan("skin_operations.manage");
  const client = useQueryClient();
  const { refresh, queues, reminders, analytics, features, attention } = health;
  const run = useMutation({
    mutationFn: refreshRecommendations,
    onSuccess: () => notifySuccess(text.requested),
    onSettled: () => client.invalidateQueries({ queryKey: keys.all }),
  });
  const at = (value: string | null) => (value ? when(value) : "—");
  const seconds = (ms: number) => text.seconds(number(Math.round(ms / 100) / 10));
  const facts = (rows: Array<[string, string]>) => (
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">{rows.map(([label, value]) => <React.Fragment key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium text-foreground">{value}</dd></React.Fragment>)}</dl>
  );
  return (
    <>
      <div aria-live="polite" className="flex flex-col gap-2">
        {attention.length === 0 ? <FormAlert tone="info">{text.good}</FormAlert> : attention.map((code) => <FormAlert key={code} tone={code === "JOBS_FAILED" || code === "REFRESH_FAILING" ? "danger" : "warning"}>{text.attention[code]}</FormAlert>)}
        <p className="text-xs text-muted-foreground">{text.checked(when(health.checkedAt))}</p>
      </div>
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title={text.totals} actions={canManage ? <BrandButton variant="outline" size="sm" isLoading={run.isPending} disabled={refresh.running && !refresh.interrupted} onClick={() => run.mutate()}>{text.refresh}</BrandButton> : null}>
          {run.error ? <FormAlert>{errorText(run.error, t, locale)}</FormAlert> : null}
          {refresh.interrupted ? <FormAlert tone="warning">{text.interrupted}</FormAlert> : refresh.running ? <FormAlert tone="info">{text.running}</FormAlert> : null}
          {facts([
            [text.last, at(refresh.lastRefreshAt)], [text.next, at(refresh.nextRunAt)], [text.duration, refresh.durationMs === null ? "—" : seconds(refresh.durationMs)],
            ...(refresh.failuresSince > 0 ? [[text.failures, number(refresh.failuresSince)] as [string, string]] : []),
          ])}
          {refresh.steps ? <details><summary className="cursor-pointer text-muted-foreground">{text.steps}</summary><div className="mt-2">{facts(Object.entries(refresh.steps).map(([step, ms]) => [text.step[step] ?? step, seconds(ms)]))}</div></details> : null}
        </Panel>
        <Panel title={text.fresh}>
          {facts([[text.freshSections, at(analytics.sectionsComputedAt)], [text.freshCounters, at(analytics.countersUpdatedAt)], [text.nextReminder, reminders.nextAt ? when(reminders.nextAt) : text.noReminder]])}
          <ul className="flex flex-col gap-2">
            {([[copy.overview.routineSwitch, features.skinRoutine], [copy.overview.recommendationSwitch, features.personalizedRecommendations]] as const).map(([label, on]) => (
              <li key={label} className="flex items-center justify-between gap-3"><span>{label}</span><StatusBadge variant={on ? "active" : "draft"}>{on ? copy.overview.on : copy.overview.off}</StatusBadge></li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title={text.queues}>
        <DataTable label={text.queues} empty={text.noJobs} head={[text.task, ...Object.values(text.columns)]} rows={queues.map((queue) => ({ key: queue.type, cells: [text.type[queue.type], ...(Object.keys(text.columns) as Array<keyof typeof text.columns>).map((column) => number(queue[column]))] }))} />
      </Panel>
    </>
  );
}

const BADGE = { PENDING: "pending", PROCESSING: "pending", SUCCEEDED: "active", DEAD: "cancelled", CANCELLED: "draft" } as const satisfies Record<JobStatus, string>;

function Jobs() {
  const { copy, t, locale, when, number } = useIntelligenceCopy();
  const text = copy.health;
  const canManage = useCan("skin_operations.manage");
  const client = useQueryClient();
  const [filter, setFilter] = React.useState<{ type?: OwnJobType; status?: JobStatus; page: number }>({ page: 1 });
  const request = { ...filter, limit: 20 };
  const query = useQuery({ queryKey: keys.jobs(request), queryFn: () => getIntelligenceJobs(request), placeholderData: keepPreviousData, refetchInterval: EVERY_MS });
  const retry = useMutation({
    mutationFn: retryIntelligenceJob,
    onSuccess: () => notifySuccess(text.retried),
    onSettled: () => client.invalidateQueries({ queryKey: keys.all }),
  });
  const result = (note: string | null) => (note === null ? "—" : note === "ERROR" ? text.error : (copy.routine.reminder[note] ?? note));
  return (
    <Panel title={text.list} hint={`${text.privacy} ${text.retryHint}`}>
      <div className="flex flex-wrap gap-2">
        <FilterSelect label={text.task} value={filter.type ?? ""} onChange={(event) => setFilter({ ...filter, page: 1, type: (event.target.value || undefined) as OwnJobType | undefined })}>
          <option value="">{text.allTypes}</option>
          {Object.entries(text.type).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </FilterSelect>
        <FilterSelect label={text.state} value={filter.status ?? ""} onChange={(event) => setFilter({ ...filter, page: 1, status: (event.target.value || undefined) as JobStatus | undefined })}>
          <option value="">{text.allStates}</option>
          {Object.entries(text.status).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </FilterSelect>
      </div>
      {retry.error ? <FormAlert>{errorText(retry.error, t, locale)}</FormAlert> : null}
      <Loaded query={query}>
        {({ items, pagination }) => (
          <>
            <DataTable
              label={text.list}
              minWidth="min-w-[720px]"
              empty={text.noJobs}
              head={[text.task, text.state, text.due, text.attempts, text.result, ...(canManage ? [text.retry] : [])]}
              rows={items.map((job) => ({
                key: job.id,
                cells: [
                  text.type[job.type], <StatusBadge key="state" variant={BADGE[job.status]}>{text.status[job.status]}</StatusBadge>, when(job.runAt), `${number(job.attempts)} / ${number(job.maxAttempts)}`, result(job.note),
                  ...(canManage ? [job.retryable ? <BrandButton key="retry" variant="outline" size="xs" isLoading={retry.isPending && retry.variables === job.id} disabled={retry.isPending} onClick={() => retry.mutate(job.id)}>{text.retry}</BrandButton> : ""] : []),
                ],
              }))}
            />
            <Pager page={pagination.page} totalPages={pagination.totalPages} onChange={(page) => setFilter({ ...filter, page })} />
          </>
        )}
      </Loaded>
    </Panel>
  );
}

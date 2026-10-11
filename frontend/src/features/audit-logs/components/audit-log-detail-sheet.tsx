"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRightIcon, ExternalLinkIcon } from "lucide-react";
import { SlideOver } from "@/design-system/components/modals";
import { Can } from "@/components/shared/can";
import { ApiErrorState } from "@/components/ui/errors";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuditLog } from "../hooks/use-audit-logs";
import type { AuditJson, AuditLogItem } from "../types/audit-log.types";
import {
  auditActionLabel,
  auditChanges,
  auditEntityLabel,
  auditEntityRoute,
  formatAuditValue,
  humanizeKey,
} from "../utils/audit-log-format";
import { AuditActionBadge, AuditActorLabel, AuditModuleBadge } from "./audit-log-badges";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function AuditLogDetailSheet({
  logId,
  initial,
  onClose,
}: {
  logId: string | null;
  initial?: AuditLogItem;
  onClose: () => void;
}) {
  const { data: log, isPending, error, refetch, isFetching } = useAuditLog(logId, initial);

  return (
    <SlideOver
      isOpen={Boolean(logId)}
      onClose={onClose}
      title={log ? auditActionLabel(log.action) : "Audit entry"}
      description={log ? `${formatDate(log.createdAt)} at ${formatTime(log.createdAt)}` : undefined}
    >
      {log ? (
        <AuditLogDetails log={log} />
      ) : error ? (
        <ApiErrorState error={error} resource="audit entry" onRetry={() => refetch()} isRetrying={isFetching} compact />
      ) : isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading audit entry">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : null}
    </SlideOver>
  );
}

function AuditLogDetails({ log }: { log: AuditLogItem }) {
  const route = auditEntityRoute(log);
  const changes = auditChanges(log.oldValue, log.newValue);

  return (
    <div className="flex flex-col gap-6 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <AuditActionBadge action={log.action} />
        <AuditModuleBadge module={log.module} />
      </div>

      <Section title="Performed by">
        <AuditActorLabel actor={log.actor} size="default" />
        {log.actor?.email ? <p className="text-[11px] text-muted-foreground">{log.actor.email}</p> : null}
      </Section>

      <Section title="Entity">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
          <span className="font-mono text-[11px] text-foreground" title={log.entityId ?? undefined}>
            {auditEntityLabel(log)}
          </span>
          {route ? (
            <Can permission={route.permission}>
              <Link
                href={route.href}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Open record
                <ExternalLinkIcon className="size-3" aria-hidden="true" />
              </Link>
            </Can>
          ) : null}
        </div>
        {log.entityId ? <p className="break-all font-mono text-[10px] text-muted-foreground">{log.entityId}</p> : null}
      </Section>

      <Section title="Changes">
        {changes.length === 0 ? (
          <p className="text-muted-foreground">No field changes were recorded for this action.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Field</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Before</th>
                  <th scope="col" className="w-4 px-0 py-2">
                    <span className="sr-only">to</span>
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {changes.map((change) => (
                  <tr key={change.key} className={cn(change.changed ? "bg-amber-50/60 dark:bg-amber-950/20" : undefined)}>
                    <th scope="row" className="px-3 py-2 font-medium text-foreground">
                      {humanizeKey(change.key)}
                    </th>
                    <td className="break-all px-3 py-2 text-muted-foreground">{formatAuditValue(change.before)}</td>
                    <td className="px-0 py-2 text-muted-foreground">
                      <ArrowRightIcon className="size-3" aria-hidden="true" />
                    </td>
                    <td className="break-all px-3 py-2 font-medium text-foreground">{formatAuditValue(change.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {log.changes !== null ? (
        <Section title="Additional details">
          <JsonBlock value={log.changes} />
        </Section>
      ) : null}

      <Section title="Request">
        <dl className="grid grid-cols-[110px_1fr] gap-2 text-[11px]">
          <dt className="text-muted-foreground">Recorded</dt>
          <dd className="text-foreground">
            <time dateTime={log.createdAt}>{new Date(log.createdAt).toISOString().replace("T", " ").slice(0, 19)} UTC</time>
          </dd>
          <dt className="text-muted-foreground">IP address</dt>
          <dd className="font-mono text-foreground">{log.ipAddress ?? "—"}</dd>
          <dt className="text-muted-foreground">User agent</dt>
          <dd className="break-words text-foreground">{log.userAgent ?? "—"}</dd>
          <dt className="text-muted-foreground">Entry ID</dt>
          <dd className="break-all font-mono text-foreground">{log.id}</dd>
        </dl>
      </Section>
    </div>
  );
}

function JsonBlock({ value }: { value: AuditJson }) {
  return (
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

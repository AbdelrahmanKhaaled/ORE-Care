"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ActivityIcon, TruckIcon } from "lucide-react";
import { useCan } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { formatDate, formatDateTime } from "@/lib/format";
import { adminKeys } from "@/lib/query-keys";
import { getOrderTimeline, retryJob } from "@/services/api/orders.api";
import type { OperationalTimelineEntry, OrderDetail } from "@/types/admin";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 text-xs">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

const COMPLETION_LABEL: Record<NonNullable<OrderDetail["completion"]>["state"], string> = {
  NOT_RECEIVED: "Not received yet",
  AWAITING_CONFIRMATION: "Delivered · 24-hour confirmation window open",
  COMPLETED: "Completed",
  DELIVERED_LEGACY: "Delivered (before automatic completion existed)",
};

const SOURCE_LABEL: Record<string, string> = {
  CUSTOMER_CONFIRMATION: "Customer confirmed receipt",
  AUTO_TIMEOUT: "Automatic (24 hours after verified delivery)",
  PICKUP_COLLECTION: "Collected at the branch",
  ADMIN: "Administrator",
};

/** Carrier tracking (normalized + raw status, handover, delivery, expected delivery, exception) and lifecycle completion. */
export function OrderLifecycleCard({ order }: { order: OrderDetail }) {
  const tracking = order.tracking;
  const completion = order.completion;
  if (!tracking && !completion) return null;
  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={TruckIcon} title="Delivery & completion" description="Carrier events and the 24-hour completion window" />
      <dl className="flex flex-col gap-1.5">
        {tracking ? (
          <>
            <Row label="Carrier status">{tracking.status ?? "—"}{tracking.rawStatus ? ` (${tracking.rawStatus})` : ""}</Row>
            <Row label="Tracking number">{tracking.trackingNumber ?? "—"}</Row>
            <Row label="Expected delivery">{tracking.expectedDelivery ? formatDate(tracking.expectedDelivery.date) : "Not provided by the carrier"}</Row>
            <Row label="Handed to carrier">{tracking.handedOverAt ? formatDateTime(tracking.handedOverAt) : "Not yet"}</Row>
            <Row label="Carrier delivery">{tracking.deliveredAt ? formatDateTime(tracking.deliveredAt) : "—"}</Row>
          </>
        ) : null}
        {completion ? (
          <>
            <Row label="Completion">{COMPLETION_LABEL[completion.state] ?? completion.state}</Row>
            {completion.receivedAt ? <Row label="Received">{formatDateTime(completion.receivedAt)}</Row> : null}
            {completion.autoCompleteDueAt && !completion.completedAt ? <Row label="Auto-completes at">{formatDateTime(completion.autoCompleteDueAt)}</Row> : null}
            {completion.completedAt ? <Row label="Completed">{`${formatDateTime(completion.completedAt)} · ${SOURCE_LABEL[completion.source ?? ""] ?? completion.source ?? ""}`}</Row> : null}
          </>
        ) : null}
      </dl>
      {tracking?.exception ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          <span className="font-semibold">Carrier exception:</span> {tracking.exception.reason}. The order is never completed or cancelled automatically; decide the next step.
        </p>
      ) : null}
    </SurfaceCard>
  );
}

const KIND_LABEL: Record<OperationalTimelineEntry["kind"], string> = { ORDER_EVENT: "Order", SHIPMENT_EVENT: "Carrier", WEBHOOK: "Webhook", JOB: "Job" };

/**
 * Operational timeline (administrators): order events with source, actor, internal and customer notes, carrier status events,
 * Logestechs webhook deliveries and background jobs (failures are visible; DEAD jobs can be retried, audited).
 */
export function OrderOperationsCard({ orderId }: { orderId: string }) {
  const canUpdate = useCan("orders.update");
  const queryClient = useQueryClient();
  const timeline = useQuery({ queryKey: adminKeys.orders.timeline(orderId), queryFn: () => getOrderTimeline(orderId) });
  const retry = useMutation({
    mutationFn: retryJob,
    onSuccess: () => {
      toast.success("Job scheduled for retry");
      queryClient.invalidateQueries({ queryKey: adminKeys.orders.timeline(orderId) });
      queryClient.invalidateQueries({ queryKey: adminKeys.orders.detail(orderId) });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Retry failed"),
  });
  const entries = [...(timeline.data?.entries ?? [])].reverse();

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={ActivityIcon} tone="amber" title="Operational timeline" description="Integrations, automatic steps, failures and retries (admin only)" />
      {timeline.isPending ? <p className="text-xs text-muted-foreground">Loading…</p> : null}
      {timeline.isError ? <p role="alert" className="text-xs text-destructive">The operational timeline could not be loaded.</p> : null}
      {entries.length > 0 ? (
        <ol className="flex flex-col gap-3" aria-label="Operational timeline">
          {entries.map((entry, index) => {
            const jobId = entry.kind === "JOB" ? (entry.details?.id as string | undefined) : undefined;
            const failed = entry.status === "DEAD" || entry.type.endsWith("_FAILED") || entry.type.endsWith("_UNRESOLVED");
            return (
              <li key={`${entry.kind}-${entry.type}-${entry.occurredAt}-${index}`} className="flex flex-col gap-1 border-s-2 border-border ps-3 text-xs">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase">{KIND_LABEL[entry.kind]}</span>
                  <span className={failed ? "font-semibold text-destructive" : "font-semibold"}>{entry.type}</span>
                  {entry.status && entry.kind === "ORDER_EVENT" ? <span className="text-muted-foreground">→ {entry.status}</span> : null}
                  {entry.source ? <span className="text-muted-foreground">· {entry.source}</span> : null}
                  <time dateTime={entry.occurredAt} className="text-[11px] text-muted-foreground">{formatDateTime(entry.occurredAt)}</time>
                  {entry.kind === "ORDER_EVENT" && entry.customerVisible === false ? <span className="text-[10px] text-muted-foreground">(internal)</span> : null}
                </span>
                {entry.customerNote ? <span className="rounded bg-primary/5 px-2 py-1">Customer note: {entry.customerNote}</span> : null}
                {entry.internalNote ? <span className="rounded bg-muted/60 px-2 py-1">Internal: {entry.internalNote}</span> : null}
                {entry.reasonCode ? <span className="text-muted-foreground">Reason code: {entry.reasonCode}</span> : null}
                {entry.kind === "JOB" && entry.details?.lastError ? (
                  <span className="text-destructive">Last error: {String(entry.details.lastError)} (attempt {String(entry.details.attempts)}/{String(entry.details.maxAttempts)})</span>
                ) : null}
                {canUpdate && jobId && (entry.status === "DEAD" || entry.status === "CANCELLED") ? (
                  <BrandButton size="xs" variant="outline" className="self-start" isLoading={retry.isPending} onClick={() => retry.mutate(jobId)}>
                    Retry job
                  </BrandButton>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : timeline.isSuccess ? (
        <p className="text-xs text-muted-foreground">No operational events yet.</p>
      ) : null}
    </SurfaceCard>
  );
}

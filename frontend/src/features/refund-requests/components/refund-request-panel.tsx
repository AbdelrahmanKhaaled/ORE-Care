"use client";

import * as React from "react";
import Link from "next/link";
import { useCan } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { RefundStatusBadge } from "@/features/orders/components/order-badges";
import { formatDate, formatMoney, formatTime } from "@/lib/format";
import type { RefundRequest } from "@/types/admin";
import { RefundActionDialog, type RefundDialogKind } from "./refund-action-dialog";
import { RevealPayoutDialog } from "./reveal-payout-dialog";
import { AfterSalesDetails, InspectionDialog } from "./after-sales-details";
import { useRefundAction } from "../hooks/use-refund-requests";

const when = (iso: string) => `${formatDate(iso)} · ${formatTime(iso)}`;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 text-xs">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** One refund request with its admin-only details and the workflow actions its status allows. */
export function RefundRequestPanel({ request, showOrderLink = false }: { request: RefundRequest; showOrderLink?: boolean }) {
  const canUpdate = useCan("orders.update");
  const canReveal = useCan("refunds.reveal_payout");
  const [revealing, setRevealing] = React.useState(false);
  const [dialog, setDialog] = React.useState<RefundDialogKind | null>(null);
  const [inspecting, setInspecting] = React.useState(false);
  const action = useRefundAction();
  const { status } = request;
  const type = request.requestType ?? "REFUND";
  const hasPayout = type !== "EXCHANGE" && (request.approvedAmount ?? request.requestedAmount) > 0;
  // A refund of returned goods is paid only after the inspection (the API refuses it with RETURN_NOT_INSPECTED).
  const awaitingInspection = type === "REFUND" && !request.inspectedAt;
  const payoutBlocked = request.awaitingPayoutDetails;

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-border/70 p-4" aria-label={`Refund request ${request.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <RefundStatusBadge status={status} />
          <span className="text-[11px] text-muted-foreground">{type === "REFUND" ? (request.isFullRefund ? "Full refund" : "Partial refund") : type === "EXCHANGE" ? "Exchange" : "Delay cancellation"}</span>
          {showOrderLink && request.order ? (
            <Link href={`/orders/${request.orderId}`} className="font-mono text-xs font-semibold underline">
              {request.order.orderNumber}
            </Link>
          ) : null}
        </div>
        <time dateTime={request.createdAt} className="text-[11px] text-muted-foreground">
          Requested {when(request.createdAt)}
        </time>
      </div>

      {request.order ? (
        <p className="text-xs text-muted-foreground">
          {request.order.customerName} · {request.order.customerPhone}
        </p>
      ) : null}

      <ul className="flex flex-col gap-1 text-xs">
        {request.items.map((item) => (
          <li key={item.orderItemId} className="flex justify-between gap-3">
            <span>
              {item.quantity} × {item.productName}
              {item.sizeLabel ? ` (${item.sizeLabel})` : ""}
            </span>
            <span className="tabular-nums text-muted-foreground">{formatMoney(item.amount, request.currency)}</span>
          </li>
        ))}
      </ul>

      <AfterSalesDetails request={request} />

      <dl className="flex flex-col gap-1.5 border-t border-border/60 pt-3">
        <Row label="Requested amount">{formatMoney(request.requestedAmount, request.currency)}</Row>
        <Row label="Approved amount">{request.approvedAmount === null ? "—" : formatMoney(request.approvedAmount, request.currency)}</Row>
        <Row label="Money returned">{request.moneyReturned ? `Yes${request.processedAt ? ` · ${when(request.processedAt)}` : ""}` : "No"}</Row>
        <Row label="Payout destination">
          {request.payoutMask ? `${request.payoutMethod === "IBAN" ? "IBAN" : "E-wallet"} ${request.payoutMask}` : "Not provided yet"}
        </Row>
        <Row label="Payout attempts">{request.attempts}</Row>
        {request.payoutReference ? <Row label="Payout reference">{request.payoutReference}</Row> : null}
      </dl>

      <div className="flex flex-col gap-1">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Customer reason</p>
        <p className="whitespace-pre-wrap rounded-lg bg-muted/60 px-3 py-2 text-xs">{request.reason}</p>
      </div>

      {request.lastError ? (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          <span className="font-semibold">Last payout error (admin only):</span> {request.lastError}
        </p>
      ) : null}

      {request.history.length > 0 ? (
        <ol className="flex flex-col gap-2 border-s border-border ps-3" aria-label="Refund timeline">
          {request.history.map((entry) => (
            <li key={`${entry.toStatus}-${entry.createdAt}`} className="flex flex-col gap-0.5 text-xs">
              <span className="flex flex-wrap items-center gap-2">
                <RefundStatusBadge status={entry.toStatus} />
                <time dateTime={entry.createdAt} className="text-[11px] text-muted-foreground">{when(entry.createdAt)}</time>
              </span>
              {entry.note ? <span className="rounded-lg bg-muted/60 px-3 py-1.5 leading-relaxed">{entry.note}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}

      {canUpdate ? (
        <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap gap-2">
            {status === "REQUESTED" ? (
              <>
                <BrandButton size="sm" onClick={() => setDialog("approve")}>Approve</BrandButton>
                <BrandButton size="sm" variant="dangerOutline" onClick={() => setDialog("reject")}>Reject</BrandButton>
              </>
            ) : null}
            {status === "APPROVED" && type !== "CANCELLATION" && !request.inspectedAt ? (
              <BrandButton size="sm" variant="outline" onClick={() => setInspecting(true)}>Record return inspection</BrandButton>
            ) : null}
            {status === "APPROVED" && type === "EXCHANGE" && request.inspectedAt ? (
              <BrandButton size="sm" isLoading={action.isPending} onClick={() => action.mutate({ kind: "completeExchange", id: request.id })}>Complete exchange</BrandButton>
            ) : null}
            {(status === "APPROVED" || status === "FAILED") && hasPayout && !awaitingInspection ? (
              <BrandButton size="sm" disabled={payoutBlocked} onClick={() => setDialog("process")}>
                {status === "FAILED" ? "Retry payout" : "Start payout"}
              </BrandButton>
            ) : null}
            {status === "PROCESSING" || status === "UNKNOWN" ? (
              <BrandButton size="sm" variant="outline" onClick={() => setDialog("result")}>Record result</BrandButton>
            ) : null}
          </div>
          {(status === "APPROVED" || status === "FAILED") && hasPayout && awaitingInspection ? (
            <p className="text-[11px] text-muted-foreground">Record the return inspection before the payout: the refund is capped to the units actually received.</p>
          ) : null}
          {(status === "APPROVED" || status === "FAILED") && payoutBlocked ? (
            <p className="text-[11px] text-muted-foreground">
              The customer has not provided payout details (IBAN or e-wallet) yet, so the payout can&apos;t start. They have been asked to provide them.
            </p>
          ) : null}
          {status === "APPROVED" ? (
            <p className="text-[11px] text-muted-foreground">Approved only: no money has been returned until a payout is recorded as Refunded.</p>
          ) : null}
          {status === "UNKNOWN" ? (
            <p className="text-[11px] text-muted-foreground">The outcome is uncertain. Verify the transfer, then record Refunded or Failed. Never pay again blindly.</p>
          ) : null}
        </div>
      ) : null}

      {canReveal && request.payoutMask && ["APPROVED", "PROCESSING", "FAILED", "UNKNOWN"].includes(status) ? (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <BrandButton size="sm" variant="outline" onClick={() => setRevealing(true)}>Reveal payout destination</BrandButton>
          <span>Audited access for payout operators.</span>
        </div>
      ) : null}
      {revealing ? <RevealPayoutDialog requestId={request.id} onClose={() => setRevealing(false)} /> : null}

      {dialog ? <RefundActionDialog key={dialog} request={request} kind={dialog} onClose={() => setDialog(null)} /> : null}
      {inspecting ? <InspectionDialog request={request} onClose={() => setInspecting(false)} /> : null}
    </article>
  );
}

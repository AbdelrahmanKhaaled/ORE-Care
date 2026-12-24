"use client";

import { LabelledUserText } from "@/features/orders/components/user-text";
import { Minus, Plus } from "lucide-react";
import { useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, describedBy } from "@/components/ui/field";
import { Input, fieldSurface } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusNote } from "@/features/orders/components/order-tracker";
import { useCreateRefundRequest, useRefundRequests, useSaveRefundPayout } from "@/features/orders/hooks/use-orders";
import {
  REFUND_REASON_CODES,
  REFUND_REASON_MAX,
  REFUND_REASON_MIN,
  estimateRefund,
  formatOrderDateTime,
  refundActionError,
  refundStatusInfo,
} from "@/features/orders/lib/orders";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { OrderDetail, RefundEligibility, RefundPayoutMethod, RefundReasonCode, RefundRequest } from "@/types/order";

const RECEIVED: OrderDetail["status"][] = ["DELIVERED", "PICKED_UP"];

/** Refunds of a received order (Delivery: delivered, Pickup: picked up). Tracked separately from the fulfillment status. */
export function RefundRequests({ order }: { order: OrderDetail }) {
  const received = RECEIVED.includes(order.status);
  const query = useRefundRequests(order.id, received);
  const [open, setOpen] = useState(false);

  if (!received) return null;
  if (query.isPending) return <Skeleton className="h-24 rounded-panel" />;
  if (query.isError) {
    return (
      <section aria-labelledby="refunds-heading" className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6">
        <h2 id="refunds-heading" className="text-lg font-bold tracking-tight text-ink">Refunds</h2>
        <Alert tone="danger">We couldn&apos;t load your refund requests.</Alert>
        <Button variant="outline" onClick={() => void query.refetch()}>Try again</Button>
      </section>
    );
  }

  const { eligibility, requests } = query.data;
  const canRequest = Boolean(order.canRequestRefund) && eligibility.eligible;
  // While the form is open it stays mounted: the order and its refund list refresh at different moments after a submit.
  if (requests.length === 0 && !canRequest && !open) return null;

  return (
    <section aria-labelledby="refunds-heading" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6">
      <h2 id="refunds-heading" className="text-lg font-bold tracking-tight text-ink">Refunds</h2>
      {requests.length > 0 ? (
        <ul className="flex flex-col gap-4">
          {requests.map((request) => (
            <li key={request.id}>
              <RefundCard orderId={order.id} request={request} />
            </li>
          ))}
        </ul>
      ) : null}
      {/* Stay mounted while open: a full refund leaves nothing to request, which must not swallow the success message. */}
      {open ? (
        <RefundForm orderId={order.id} eligibility={eligibility} onClose={() => setOpen(false)} />
      ) : canRequest ? (
        <Button variant="outline" onClick={() => setOpen(true)}>Request a refund</Button>
      ) : null}
    </section>
  );
}

interface Selection {
  checked: boolean;
  quantity: number;
}

function RefundForm({ orderId, eligibility, onClose }: { orderId: string; eligibility: RefundEligibility; onClose: () => void }) {
  const items = eligibility.items.filter((item) => item.availableQuantity > 0);
  const [selection, setSelection] = useState<Record<string, Selection>>(() =>
    Object.fromEntries(items.map((item) => [item.orderItemId, { checked: false, quantity: 1 }])),
  );
  const [reasonCode, setReasonCode] = useState<RefundReasonCode | "">("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const mutation = useCreateRefundRequest(orderId);
  // One key per attempt: a retry of the same payload reuses it so the server replays instead of duplicating.
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  const chosen = items.filter((item) => selection[item.orderItemId]?.checked);
  const estimate = estimateRefund(
    chosen,
    chosen.map((item) => selection[item.orderItemId]?.quantity ?? 0),
  );
  const trimmed = reason.trim();
  const reasonError =
    trimmed.length < REFUND_REASON_MIN
      ? `Please tell us why (at least ${REFUND_REASON_MIN} characters).`
      : trimmed.length > REFUND_REASON_MAX
        ? `Please keep it under ${REFUND_REASON_MAX} characters.`
        : undefined;
  const itemsError = chosen.length === 0 ? "Select at least one item." : undefined;

  const serverFieldError = isApiError(mutation.error) && (mutation.error.status === 422 || mutation.error.status === 400) ? mutation.error.errors : [];
  const serverReasonError = serverFieldError.find((error) => error.path === "reason")?.message;
  const generalError =
    mutation.error && !(serverReasonError && serverFieldError.length === 1) ? refundActionError(mutation.error) : null;

  function setItem(id: string, patch: Partial<Selection>) {
    setSelection((current) => ({ ...current, [id]: { ...(current[id] as Selection), ...patch } }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (mutation.isPending || mutation.isSuccess || reasonError || itemsError) return;
    const input = {
      items: chosen.map((item) => ({ orderItemId: item.orderItemId, quantity: selection[item.orderItemId]?.quantity ?? 1 })),
      ...(reasonCode && { reasonCode }),
      reason: trimmed,
    };
    const signature = JSON.stringify(input);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: crypto.randomUUID() };
    mutation.mutate({ input, idempotencyKey: attempt.current.key }, { onSuccess: () => (attempt.current = null) });
  }

  if (mutation.isSuccess) {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="success" title="Refund request submitted">
          Your request of {formatPrice(mutation.data.requestedAmount)} is under review. We&apos;ll notify you when it changes.
        </Alert>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-4 rounded-card border border-line p-4" onSubmit={submit} noValidate aria-label="Request a refund">
      <fieldset className="flex flex-col gap-3" disabled={mutation.isPending}>
        <legend className="text-sm font-semibold text-ink">Which items would you like refunded?</legend>
        {items.map((item) => {
          const state = selection[item.orderItemId] as Selection;
          const id = `refund-item-${item.orderItemId}`;
          return (
            <div key={item.orderItemId} className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3 last:border-0 last:pb-0">
              <Checkbox
                id={id}
                checked={state.checked}
                onChange={(event) => setItem(item.orderItemId, { checked: event.target.checked })}
                label={
                  <span className="flex flex-col">
                    <span className="font-semibold text-ink [overflow-wrap:anywhere]">{item.productName}</span>
                    <span className="text-xs text-muted">
                      {[item.sizeLabel, formatPrice(item.unitPrice), `${item.availableQuantity} available`].filter(Boolean).join(" • ")}
                    </span>
                  </span>
                }
              />
              {state.checked ? (
                <div role="group" aria-label={`Quantity for ${item.productName}`} className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label={`Decrease quantity of ${item.productName}`}
                    disabled={state.quantity <= 1}
                    onClick={() => setItem(item.orderItemId, { quantity: state.quantity - 1 })}
                  >
                    <Minus aria-hidden="true" />
                  </Button>
                  <span className="min-w-6 text-center font-semibold tabular-nums" data-testid={`qty-${item.orderItemId}`}>{state.quantity}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label={`Increase quantity of ${item.productName}`}
                    disabled={state.quantity >= item.availableQuantity}
                    onClick={() => setItem(item.orderItemId, { quantity: state.quantity + 1 })}
                  >
                    <Plus aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
        {touched && itemsError ? <p role="alert" className="text-[0.8125rem] font-medium text-danger">{itemsError}</p> : null}
      </fieldset>

      <Field id="refund-reason-code" label="Reason type (optional)">
        <select
          id="refund-reason-code"
          value={reasonCode}
          disabled={mutation.isPending}
          onChange={(event) => setReasonCode(event.target.value as RefundReasonCode | "")}
          className={cn(fieldSurface, "h-13 px-4 text-[0.9375rem]")}
        >
          <option value="">Select a reason type</option>
          {REFUND_REASON_CODES.map((code) => (
            <option key={code.value} value={code.value}>{code.label}</option>
          ))}
        </select>
      </Field>

      <Field id="refund-reason" label="Tell us what happened" error={(touched && reasonError) || serverReasonError || undefined}>
        <textarea
          id="refund-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={REFUND_REASON_MAX + 200}
          disabled={mutation.isPending}
          aria-invalid={Boolean((touched && reasonError) || serverReasonError)}
          aria-describedby={describedBy("refund-reason", { error: (touched && reasonError) || serverReasonError || undefined })}
          className={cn(fieldSurface, "min-h-28 p-3 text-[0.9375rem] outline-none")}
        />
      </Field>

      <p className="text-sm text-muted" data-testid="refund-estimate">
        Estimated refund: {formatPrice(estimate)}. This is only an estimate - the final amount is calculated by ORE Care (coupons and
        loyalty discounts apply; delivery and cash-on-delivery fees are not included).
      </p>

      {generalError ? <Alert tone="danger">{generalError}</Alert> : null}
      <div className="flex gap-2">
        <Button type="submit" loading={mutation.isPending}>Submit refund request</Button>
        <Button type="button" variant="ghost" disabled={mutation.isPending} onClick={onClose}>Cancel</Button>
      </div>
    </form>
  );
}

function RefundCard({ orderId, request }: { orderId: string; request: RefundRequest }) {
  const info = refundStatusInfo(request);
  const history = [...request.history].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const showPayoutForm = request.awaitingPayoutDetails && ["REQUESTED", "APPROVED", "FAILED"].includes(request.status);

  return (
    <article aria-label={`Refund request, ${info.label}`} className="flex flex-col gap-3 rounded-card border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={info.tone}>
          <span className="sr-only">Refund status: </span>
          {info.label}
        </Badge>
        <Badge tone="outline">{request.isFullRefund ? "Full refund" : "Partial refund"}</Badge>
      </div>
      <p className="text-sm text-ink-soft">{info.description}</p>

      <ul className="flex flex-col gap-1 text-sm">
        {request.items.map((item) => (
          <li key={item.orderItemId} className="flex justify-between gap-3">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {item.productName}
              {item.sizeLabel ? ` (${item.sizeLabel})` : ""} × {item.quantity}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatPrice(item.amount)}</span>
          </li>
        ))}
      </ul>

      <dl className="flex flex-col gap-1 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted">Requested amount</dt>
          <dd className="font-semibold tabular-nums">{formatPrice(request.requestedAmount)}</dd>
        </div>
        {request.approvedAmount !== null ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Approved amount</dt>
            <dd className="font-semibold tabular-nums">{formatPrice(request.approvedAmount)}</dd>
          </div>
        ) : null}
        {request.payoutMask ? (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Payout details</dt>
            <dd className="font-semibold" dir="ltr">{request.payoutMask}</dd>
          </div>
        ) : null}
      </dl>
      <LabelledUserText label="Your reason:" text={request.reason} className="text-muted" />

      {showPayoutForm ? <PayoutForm orderId={orderId} requestId={request.id} /> : null}

      <ol aria-label="Refund status history" className="flex flex-col">
        {history.map((entry, index) => (
          <li key={`${entry.toStatus}-${entry.createdAt}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
            {index < history.length - 1 ? <span aria-hidden="true" className="absolute top-4 bottom-0 left-[0.3125rem] w-px bg-line-strong" /> : null}
            <span
              aria-hidden="true"
              className={cn("relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full", entry.toStatus === "REJECTED" ? "bg-danger" : index === 0 ? "bg-brand-600" : "bg-brand-300")}
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="text-sm font-semibold text-ink">{refundStatusInfo({ status: entry.toStatus, moneyReturned: false }).label}</p>
              <p className="text-xs text-muted">
                <time dateTime={entry.createdAt}>{formatOrderDateTime(entry.createdAt)}</time>
              </p>
              <StatusNote note={entry.note} />
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

function PayoutForm({ orderId, requestId }: { orderId: string; requestId: string }) {
  const [method, setMethod] = useState<RefundPayoutMethod>("IBAN");
  const [destination, setDestination] = useState("");
  const mutation = useSaveRefundPayout(orderId, requestId);
  const inputId = `payout-destination-${requestId}`;
  const trimmed = destination.trim();

  return (
    <form
      aria-label="Refund payout details"
      className="flex flex-col gap-3 rounded-card bg-lavender p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed.length >= 5 && !mutation.isPending) mutation.mutate({ payoutMethod: method, destination: trimmed }, { onSuccess: () => setDestination("") });
      }}
    >
      <p className="text-sm font-semibold text-ink">Where should we send your refund?</p>
      <Field id={`payout-method-${requestId}`} label="Payout method">
        <select
          id={`payout-method-${requestId}`}
          value={method}
          disabled={mutation.isPending}
          onChange={(event) => setMethod(event.target.value as RefundPayoutMethod)}
          className={cn(fieldSurface, "h-13 px-4 text-[0.9375rem]")}
        >
          <option value="IBAN">Bank account (IBAN)</option>
          <option value="EWALLET">E-wallet</option>
        </select>
      </Field>
      <Field id={inputId} label={method === "IBAN" ? "IBAN" : "E-wallet number"} hint="Only the last digits are shown after saving.">
        <Input
          id={inputId}
          value={destination}
          onChange={(event) => setDestination(event.target.value)}
          autoComplete="off"
          disabled={mutation.isPending}
          aria-describedby={describedBy(inputId, { hint: "x" })}
          dir="ltr"
        />
      </Field>
      {mutation.error ? <Alert tone="danger">{refundActionError(mutation.error)}</Alert> : null}
      {mutation.isSuccess ? <Alert tone="success">Payout details saved.</Alert> : null}
      <Button type="submit" size="sm" loading={mutation.isPending} disabled={trimmed.length < 5}>Save payout details</Button>
    </form>
  );
}

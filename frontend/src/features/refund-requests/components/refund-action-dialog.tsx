"use client";

import * as React from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { RefundRequest } from "@/types/admin";
import { useRefundAction } from "../hooks/use-refund-requests";
import { describeRefundError } from "../utils/refund-errors";
import {
  approveRefundSchema,
  processRefundSchema,
  refundResultSchema,
  rejectRefundSchema,
  REFUND_NOTE_MAX,
} from "../schemas";

export type RefundDialogKind = "approve" | "reject" | "process" | "result";

interface Props {
  request: RefundRequest;
  kind: RefundDialogKind;
  onClose: () => void;
}

const SCHEMAS = {
  approve: approveRefundSchema,
  reject: rejectRefundSchema,
  process: processRefundSchema,
  result: refundResultSchema,
} as const;

type FormValues = {
  note: string;
  approvedAmount: string;
  outcome: "REFUNDED" | "FAILED" | "UNKNOWN";
  payoutReference: string;
  confirmPayoutCompleted: boolean;
  error: string;
};

const TITLE: Record<RefundDialogKind, string> = {
  approve: "Approve refund request",
  reject: "Reject refund request",
  process: "Start payout",
  result: "Record payout result",
};

const NOTE_HINT = "Shown in the customer's refund tracking and sent in their notification.";
export const CUSTOMER_NOTE_LABEL = "Note (visible to the customer)";

export function RefundActionDialog({ request, kind, onClose }: Props) {
  const mutation = useRefundAction();
  const idBase = `refund-${request.id}-${kind}`;
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(SCHEMAS[kind] as unknown as z.ZodType<FormValues, FormValues>) as never,
    defaultValues: {
      note: "",
      approvedAmount: "",
      outcome: "REFUNDED",
      payoutReference: "",
      confirmPayoutCompleted: false,
      error: "",
    },
  });
  const outcome = useWatch({ control, name: "outcome" });
  const noteLength = useWatch({ control, name: "note" })?.length ?? 0;

  function close() {
    if (!mutation.isPending) onClose();
  }

  const onSubmit = handleSubmit((values) => {
    const note = values.note.trim() || undefined;
    const done = { onSuccess: onClose };
    if (kind === "approve") {
      const amount = values.approvedAmount.trim();
      mutation.mutate(
        { kind: "decide", id: request.id, input: { status: "APPROVED", note, ...(amount ? { approvedAmount: Number(amount) } : {}) } },
        done,
      );
    } else if (kind === "reject") {
      mutation.mutate({ kind: "decide", id: request.id, input: { status: "REJECTED", note: values.note.trim() } }, done);
    } else if (kind === "process") {
      mutation.mutate({ kind: "process", id: request.id, note }, done);
    } else {
      mutation.mutate(
        {
          kind: "result",
          id: request.id,
          input:
            values.outcome === "REFUNDED"
              ? { outcome: "REFUNDED", payoutReference: values.payoutReference.trim(), confirmPayoutCompleted: true, note }
              : { outcome: values.outcome, error: values.error.trim(), note },
        },
        done,
      );
    }
  });

  const noteId = `${idBase}-note`;

  return (
    <ModalDialog
      isOpen
      onClose={close}
      title={TITLE[kind]}
      description={`Refund of ${formatMoney(request.requestedAmount, request.currency)}${request.order ? ` · Order ${request.order.orderNumber}` : ""}`}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={close} disabled={mutation.isPending}>
            Cancel
          </BrandButton>
          <BrandButton
            type="submit"
            form={`${idBase}-form`}
            size="sm"
            variant={kind === "reject" ? "destructive" : "primary"}
            isLoading={mutation.isPending}
          >
            {kind === "approve" ? "Approve request" : kind === "reject" ? "Reject request" : kind === "process" ? "Start payout" : "Save result"}
          </BrandButton>
        </>
      }
    >
      <form id={`${idBase}-form`} onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {/* The toast is rendered below the modal overlay, so the server's reason is also shown inside the dialog. */}
        {mutation.isError ? (
          <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-xs leading-relaxed text-destructive">{describeRefundError(mutation.error).message}</p>
        ) : null}
        {kind === "approve" ? (
          <>
            <p className="rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              Approving does <strong>not</strong> send any money. It only accepts the request; the customer is told the refund is approved and not paid yet.
              The payout is started and recorded as a separate step.
            </p>
            <FormField
              id={`${idBase}-amount`}
              label="Approved amount (optional)"
              hint={`Leave empty to approve the requested ${formatMoney(request.requestedAmount, request.currency)}. You can lower it, never raise it above the requested amount.`}
              error={errors.approvedAmount?.message}
            >
              <input
                {...register("approvedAmount")}
                {...describedBy(`${idBase}-amount`, errors.approvedAmount?.message, "hint")}
                inputMode="decimal"
                placeholder={String(request.requestedAmount)}
                className={fieldClass}
              />
            </FormField>
          </>
        ) : null}

        {kind === "reject" ? (
          <p className="rounded-lg bg-rose-50 p-3 text-xs leading-relaxed text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
            Rejecting releases the items and amount so the customer can request them again. Explain the reason to the customer below.
          </p>
        ) : null}

        {kind === "process" ? (
          <p className="rounded-lg bg-primary/5 p-3 text-xs leading-relaxed text-foreground/80">
            Marks a payout attempt as in progress ({request.attempts > 0 ? `attempt ${request.attempts + 1}` : "attempt 1"}). Pay the customer manually
            to their {request.payoutMethod === "IBAN" ? "IBAN" : request.payoutMethod === "EWALLET" ? "e-wallet" : "payout destination"}
            {request.payoutMask ? ` (${request.payoutMask})` : ""}, then record the result.
          </p>
        ) : null}

        {kind === "result" ? (
          <>
            <FormField id={`${idBase}-outcome`} label="Result" error={errors.outcome?.message}>
              <select id={`${idBase}-outcome`} {...register("outcome")} className={fieldClass}>
                <option value="REFUNDED">Refunded (money was returned)</option>
                <option value="FAILED">Failed (can be retried)</option>
                {request.status === "PROCESSING" ? <option value="UNKNOWN">Unknown (outcome uncertain)</option> : null}
              </select>
            </FormField>
            {outcome === "REFUNDED" ? (
              <FormField
                id={`${idBase}-reference`}
                label="Payout reference"
                required
                hint="Bank transfer number or wallet transaction id (admin only)."
                error={errors.payoutReference?.message}
              >
                <input {...register("payoutReference")} {...describedBy(`${idBase}-reference`, errors.payoutReference?.message, "hint")} className={fieldClass} />
              </FormField>
            ) : null}
            {outcome === "REFUNDED" ? (
              <label className="flex items-start gap-2 text-xs leading-relaxed">
                <input type="checkbox" {...register("confirmPayoutCompleted")} className="mt-0.5 size-4" />
                <span>
                  I confirm the money was actually transferred to the customer. This is recorded in the audit log with my name and cannot be undone.
                  {errors.confirmPayoutCompleted?.message ? <span role="alert" className="block text-destructive">{errors.confirmPayoutCompleted.message}</span> : null}
                </span>
              </label>
            ) : null}
            {outcome !== "REFUNDED" ? (
              <FormField
                id={`${idBase}-error`}
                label="Error description (internal)"
                required
                hint="Never shown to the customer."
                error={errors.error?.message}
              >
                <textarea {...register("error")} {...describedBy(`${idBase}-error`, errors.error?.message, "hint")} rows={2} className={cn(fieldClass, "resize-none")} />
              </FormField>
            ) : null}
          </>
        ) : null}

        <FormField id={noteId} label={CUSTOMER_NOTE_LABEL} required={kind === "reject"} hint={NOTE_HINT} error={errors.note?.message}>
          <textarea
            {...register("note")}
            {...describedBy(noteId, errors.note?.message, NOTE_HINT)}
            rows={3}
            className={cn(fieldClass, "resize-none")}
          />
        </FormField>
        <span className={cn("-mt-3 self-end text-[10px] tabular-nums text-muted-foreground", noteLength > REFUND_NOTE_MAX && "font-semibold text-destructive")}>
          {noteLength}/{REFUND_NOTE_MAX}
        </span>
      </form>
    </ModalDialog>
  );
}

"use client";

import * as React from "react";
import { toast } from "sonner";
import { BrandButton } from "@/design-system/components/buttons";
import { ModalDialog } from "@/design-system/components/modals";
import { fieldClass } from "@/components/shared/form-fields";
import { formatDateTime, formatMoney } from "@/lib/format";
import { fetchEvidenceUrl } from "@/services/api/refund-requests.api";
import type { InspectionOutcome, RefundRequest } from "@/types/admin";
import { useRefundAction } from "../hooks/use-refund-requests";

const TYPE_LABEL: Record<string, string> = { REFUND: "Return for refund", EXCHANGE: "Exchange", CANCELLATION: "Delay cancellation" };
const REASON_LABEL: Record<string, string> = {
  RETURN_WINDOW_CONFLICT_2_VS_3_DAYS: "Draft policy conflict: 2-day vs 3-day return window (1.1 / 1.2)",
  PERSONAL_CARE_EXCLUSION_TO_CONFIRM: "Confirm the personal-care / skin-care exclusion (1.2)",
  OUTSIDE_ALL_DRAFT_WINDOWS: "Requested after every draft return window",
  OUTSIDE_RETURN_WINDOW: "Outside the configured return window",
  OUTSIDE_EXCHANGE_WINDOW: "Outside the exchange window (1.7)",
  LATE_DEFECT_REPORT: "Defect reported after the requested 24 hours (statutory rights unaffected, 1.3)",
  EVIDENCE_NOT_PROVIDED: "No photo evidence attached",
  REASON_CODE_MISSING: "No reason code given",
  MISSING_RECEIPT_TIMESTAMP: "Receipt time unknown (historical order)",
  FORCE_MAJEURE_EXCEPTION_TO_ASSESS: "Assess the force-majeure exception (4.3)",
  DELAY_ANCHOR_INTERPRETATION: "Delay anchor (contract date vs agreed date) needs confirmation",
};
const OUTCOMES: InspectionOutcome[] = ["RESELLABLE", "OPENED", "DAMAGED", "DEFECTIVE", "NOT_RECEIVED"];

/** Type, policy decision, manual-review reasons, replacements, price difference, inspection and evidence of one request. */
export function AfterSalesDetails({ request }: { request: RefundRequest }) {
  const decision = request.policyEvaluation?.decision;
  const [opening, setOpening] = React.useState<string | null>(null);
  const openEvidence = async (evidenceId: string) => {
    setOpening(evidenceId);
    try {
      const url = await fetchEvidenceUrl(request.id, evidenceId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      toast.error("The evidence could not be opened");
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-muted px-2 py-0.5 font-semibold">{TYPE_LABEL[request.requestType ?? "REFUND"]}</span>
        {request.reasonCode ? <span className="text-muted-foreground">Reason: {request.reasonCode}</span> : null}
        {request.reviewRequired ? (
          <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">Manual review</span>
        ) : null}
        {request.policyVersion ? <span className="text-muted-foreground">Policy {request.policyVersion}</span> : null}
      </div>
      {decision ? (
        <p className="rounded-lg bg-muted/50 px-3 py-2">
          Policy decision: <span className="font-semibold">{decision.status}</span> (sections {decision.rules.join(", ")})
          {decision.deadline ? ` · deadline ${formatDateTime(decision.deadline)}` : ""}
        </p>
      ) : null}
      {request.reviewReasons && request.reviewReasons.length > 0 ? (
        <ul className="list-disc ps-5 text-amber-800 dark:text-amber-300" aria-label="Manual review reasons">
          {request.reviewReasons.map((reason) => <li key={reason}>{REASON_LABEL[reason] ?? reason}</li>)}
        </ul>
      ) : null}
      {request.items.some((item) => item.replacementProductName) ? (
        <ul className="flex flex-col gap-0.5" aria-label="Replacements">
          {request.items.filter((item) => item.replacementProductName).map((item) => (
            <li key={item.orderItemId}>
              {item.quantity} × {item.productName} → {item.replacementProductName}
              {item.replacementUnitPrice !== null && item.replacementUnitPrice !== undefined ? ` (${formatMoney(item.replacementUnitPrice, request.currency)} each)` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {request.priceDifference ? (
        <p>
          Price difference: <span className="font-semibold">{formatMoney(Math.abs(request.priceDifference.amount), request.currency)}</span>{" "}
          {request.priceDifference.direction === "CUSTOMER_PAYS" ? "owed by the customer" : request.priceDifference.direction === "STORE_REFUNDS" ? "owed to the customer" : ""}
          {" · "}{request.priceDifference.status === "PENDING_MANUAL_SETTLEMENT" ? "settle manually (never charged or refunded automatically)" : request.priceDifference.status}
        </p>
      ) : null}
      {request.inspectedAt ? (
        <ul className="flex flex-col gap-0.5" aria-label="Inspection">
          {request.items.map((item) => (
            <li key={item.orderItemId}>
              Received {item.receivedQuantity ?? 0}/{item.quantity} × {item.productName}: {item.inspectionOutcome}
              {item.restockQuantity ? ` · ${item.restockQuantity} recorded as resellable for the ERP` : ""}
            </li>
          ))}
          {request.refundDueAt ? <li className="text-muted-foreground">Draft refund SLA: {formatDateTime(request.refundDueAt)}</li> : null}
        </ul>
      ) : null}
      {request.evidence && request.evidence.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Evidence:</span>
          {request.evidence.map((item, index) => (
            <BrandButton key={item.id} size="xs" variant="outline" isLoading={opening === item.id} onClick={() => openEvidence(item.id)}>
              Photo {index + 1}
            </BrandButton>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Item-level receipt and inspection of returned goods (recorded once). */
export function InspectionDialog({ request, onClose }: { request: RefundRequest; onClose: () => void }) {
  const mutation = useRefundAction();
  const [rows, setRows] = React.useState(() =>
    request.items.map((item) => ({ orderItemId: item.orderItemId, productName: item.productName, quantity: item.quantity, receivedQuantity: item.quantity,
      inspectionOutcome: "RESELLABLE" as InspectionOutcome })));
  const [note, setNote] = React.useState("");
  const update = (index: number, patch: Partial<(typeof rows)[number]>) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const submit = () => mutation.mutate(
    { kind: "inspect", id: request.id, input: { items: rows.map(({ orderItemId, receivedQuantity, inspectionOutcome }) => ({ orderItemId, receivedQuantity, inspectionOutcome })),
      ...(note.trim() && { note: note.trim() }) } },
    { onSuccess: onClose },
  );

  return (
    <ModalDialog isOpen onClose={() => !mutation.isPending && onClose()} title="Record return inspection" description="Opened, damaged or defective goods are never recorded as resellable."
      footer={<>
        <BrandButton size="sm" variant="outline" onClick={onClose} disabled={mutation.isPending}>Cancel</BrandButton>
        <BrandButton size="sm" onClick={submit} isLoading={mutation.isPending}>Save inspection</BrandButton>
      </>}>
      <div className="flex flex-col gap-3">
        {rows.map((row, index) => (
          <fieldset key={row.orderItemId} className="flex flex-col gap-1 rounded-lg border border-border p-2 text-xs">
            <legend className="px-1 font-semibold">{row.productName} (requested {row.quantity})</legend>
            <label className="flex items-center justify-between gap-2">Received quantity
              <input type="number" min={0} max={row.quantity} value={row.receivedQuantity} className={`${fieldClass} w-24`}
                onChange={(event) => update(index, { receivedQuantity: Math.max(0, Math.min(row.quantity, Number(event.target.value) || 0)) })} />
            </label>
            <label className="flex items-center justify-between gap-2">Outcome
              <select value={row.inspectionOutcome} className={`${fieldClass} w-40`}
                onChange={(event) => update(index, { inspectionOutcome: event.target.value as InspectionOutcome, ...(event.target.value === "NOT_RECEIVED" && { receivedQuantity: 0 }) })}>
                {OUTCOMES.map((outcome) => <option key={outcome} value={outcome}>{outcome}</option>)}
              </select>
            </label>
          </fieldset>
        ))}
        <label className="flex flex-col gap-1 text-xs">Note to the customer (optional)
          <textarea rows={2} value={note} maxLength={255} onChange={(event) => setNote(event.target.value)} className={fieldClass} />
        </label>
      </div>
    </ModalDialog>
  );
}

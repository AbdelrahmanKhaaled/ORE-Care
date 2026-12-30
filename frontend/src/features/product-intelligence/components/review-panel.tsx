"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { HistoryIcon, ListChecksIcon, ShieldCheckIcon } from "lucide-react";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { useCan } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { ModalDialog } from "@/design-system/components/modals";
import { notifySuccess } from "@/lib/notify";
import { transitionReview } from "@/services/api/product-intelligence.api";
import type { CompletenessPart, IntelligenceField, ProductIntelligence } from "@/types/product-intelligence";
import { useIntelligenceHistory } from "../hooks/use-product-intelligence";
import { useIntelligenceLanguage } from "../language";
import { errorText } from "../utils/state";
import { FormAlert, LoadError, Pager, ReviewBadge } from "./shared";

// -----------------------------------------------------------------------------
// Completeness and eligibility: four separate answers, never merged into one "ready" flag.
// -----------------------------------------------------------------------------

export function CompletenessPanel({ data }: { data: ProductIntelligence }) {
  const { t } = useIntelligenceLanguage();
  const { routine, recommendation } = data.eligibility;
  return (
    <SurfaceCard>
      <CardHeading icon={ListChecksIcon} title={t.sections.completeness} />
      <p className="mt-2 text-[11px] text-muted-foreground">{t.sections.completenessHint}</p>
      <div className="mt-4 flex flex-col gap-5">
        <Part title={t.eligibility.routine} part={data.completeness.routine} eligible={routine.eligible} reasons={routine.reasons} />
        <Part
          title={t.eligibility.recommendation}
          part={data.completeness.recommendation}
          eligible={recommendation.eligible}
          reasons={recommendation.reasons}
        />
        <p className="text-[11px] text-muted-foreground">{t.eligibility.routineNote}</p>
      </div>
    </SurfaceCard>
  );
}

function Part({ title, part, eligible, reasons }: { title: string; part: CompletenessPart; eligible: boolean; reasons: string[] }) {
  const { t } = useIntelligenceLanguage();
  return (
    <section aria-label={title} className="flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-foreground">{title}</h3>
        <StatusBadge variant={eligible ? "active" : "draft"}>{eligible ? t.eligibility.eligible : t.eligibility.notEligible}</StatusBadge>
      </div>
      {part.percent === null ? (
        <p className="text-muted-foreground">{t.eligibility.notApplicable}</p>
      ) : (
        <>
          <div
            role="progressbar"
            aria-label={`${t.sections.completeness}: ${title}`}
            aria-valuenow={part.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${part.percent}%` }} />
          </div>
          <p className="text-muted-foreground">
            {t.eligibility.percent(part.percent)}
            {part.missing.length === 0 ? ` · ${t.eligibility.complete}` : ""}
          </p>
        </>
      )}
      {part.missing.length > 0 ? (
        <div>
          <p className="font-medium text-foreground">{t.eligibility.missing}</p>
          <ul className="ms-4 list-disc text-muted-foreground">
            {part.missing.map((code) => (
              <li key={code}>{t.missing[code]}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {reasons.length > 0 ? (
        <ul className="ms-4 list-disc text-muted-foreground" aria-label={`${title}: ${t.eligibility.notEligible}`}>
          {reasons.map((code) => (
            <li key={code}>{t.reasons[code as keyof typeof t.reasons] ?? code}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

// -----------------------------------------------------------------------------
// Review workflow
// -----------------------------------------------------------------------------

type Action = "submit" | "approve" | "request-revision";

export function ReviewPanel({
  data,
  isDirty,
  readOnly,
  onSaved,
}: {
  data: ProductIntelligence;
  isDirty: boolean;
  readOnly: boolean;
  onSaved: (data: ProductIntelligence) => void;
}) {
  const { t, when } = useIntelligenceLanguage();
  const canEdit = useCan("products.update") && !readOnly;
  const canApprove = useCan("products.approve_intelligence") && !readOnly;
  const [action, setAction] = React.useState<Action | null>(null);
  const { review } = data;

  const actions: Action[] = [];
  if (review.version > 0) {
    if (canEdit && (review.status === "DRAFT" || review.status === "NEEDS_REVISION")) actions.push("submit");
    if (canApprove && review.status === "PENDING_REVIEW") actions.push("approve");
    if (canApprove && (review.status === "PENDING_REVIEW" || review.status === "APPROVED")) actions.push("request-revision");
  }
  const actor = (at: string | null, by: { fullName: string } | null) => (at ? `${by?.fullName ?? t.review.system} · ${when(at)}` : "—");
  const facts = [
    [t.review.version, String(review.version)],
    [t.review.approvedVersion, review.approvedVersion === null ? "—" : String(review.approvedVersion)],
    [t.review.reviewedBy, actor(review.reviewedAt, review.reviewedBy)],
    [t.review.createdBy, actor(review.createdAt, review.createdBy)],
    [t.review.updatedBy, actor(review.updatedAt, review.updatedBy)],
  ];

  return (
    <SurfaceCard>
      <CardHeading icon={ShieldCheckIcon} title={t.sections.review} tone="violet" action={<ReviewBadge status={review.status} />} />
      <p className="mt-2 text-[11px] text-muted-foreground">{t.sections.reviewHint}</p>
      {review.status === "APPROVED" && !review.approvalCurrent ? (
        <div className="mt-3">
          <FormAlert tone="warning">{t.review.stale}</FormAlert>
        </div>
      ) : null}
      {review.note ? (
        <div className="mt-3 rounded-lg bg-muted/40 p-3 text-xs">
          <p className="font-semibold text-foreground">{t.review.lastNote}</p>
          <p dir="auto" className="whitespace-pre-line text-muted-foreground">{review.note}</p>
        </div>
      ) : null}
      <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[11px]">
        {facts.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-foreground">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      {actions.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-border/60 pt-4">
          {actions.map((item) => (
            <BrandButton
              key={item}
              size="sm"
              variant={item === "request-revision" ? "outline" : item === "approve" ? "violet" : "primary"}
              disabled={isDirty}
              onClick={() => setAction(item)}
            >
              {ACTION_LABEL[item](t)}
            </BrandButton>
          ))}
          {isDirty ? <p className="w-full text-[11px] text-muted-foreground">{t.review.saveFirst}</p> : null}
        </div>
      ) : null}
      {!canApprove && !readOnly && review.status === "PENDING_REVIEW" ? (
        <p className="mt-3 text-[11px] text-muted-foreground">{t.review.needsPermission}</p>
      ) : null}
      <History productId={data.product.id} />
      {action ? (
        <ReviewDialog
          action={action}
          data={data}
          onClose={() => setAction(null)}
          onSaved={(saved) => {
            setAction(null);
            onSaved(saved);
          }}
        />
      ) : null}
    </SurfaceCard>
  );
}

type T = ReturnType<typeof useIntelligenceLanguage>["t"];
const ACTION_LABEL: Record<Action, (t: T) => string> = {
  submit: (t) => t.review.submit,
  approve: (t) => t.review.approve,
  "request-revision": (t) => t.review.requestRevision,
};

function ReviewDialog({
  action,
  data,
  onClose,
  onSaved,
}: {
  action: Action;
  data: ProductIntelligence;
  onClose: () => void;
  onSaved: (data: ProductIntelligence) => void;
}) {
  const { t, locale } = useIntelligenceLanguage();
  const [note, setNote] = React.useState("");
  const [noteError, setNoteError] = React.useState<string>();
  const noteId = React.useId();
  const mutation = useMutation({
    mutationFn: () => transitionReview(data.product.id, action, data.review.version, note.trim() || null),
    onSuccess: (saved) => {
      notifySuccess(action === "submit" ? t.review.submitted : action === "approve" ? t.review.approved : t.review.revisionRequested);
      onSaved(saved);
    },
  });
  const required = action === "request-revision";
  const [title, body] = {
    submit: [t.review.submitTitle, t.review.submitBody],
    approve: [t.review.approveTitle, t.review.approveBody],
    "request-revision": [t.review.revisionTitle, t.review.revisionBody],
  }[action];

  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      title={title}
      closeLabel={t.common.close}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={onClose} disabled={mutation.isPending}>
            {t.common.cancel}
          </BrandButton>
          <BrandButton
            size="sm"
            isLoading={mutation.isPending}
            onClick={() => {
              if (required && !note.trim()) return setNoteError(t.review.noteRequired);
              mutation.mutate();
            }}
          >
            {ACTION_LABEL[action](t)}
          </BrandButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-xs leading-relaxed text-foreground/80">{body}</p>
        <FormField id={noteId} label={t.review.note} required={required} error={noteError}>
          <textarea
            {...describedBy(noteId, noteError)}
            dir="auto"
            rows={3}
            maxLength={1000}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              setNoteError(undefined);
            }}
            className={fieldClass}
          />
        </FormField>
        {mutation.error ? <FormAlert>{errorText(mutation.error, t, locale)}</FormAlert> : null}
      </div>
    </ModalDialog>
  );
}

function History({ productId }: { productId: string }) {
  const { t, when, locale } = useIntelligenceLanguage();
  const [open, setOpen] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const query = useIntelligenceHistory(productId, page, open);
  const fieldName = (field: string) => t.fields[field as IntelligenceField] ?? t.extraFields[field] ?? field;

  return (
    <div className="mt-4 border-t border-border/60 pt-3">
      <BrandButton
        variant="ghost"
        size="xs"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        leftIcon={<HistoryIcon className="size-3.5" aria-hidden="true" />}
      >
        {t.review.history}
      </BrandButton>
      {!open ? null : query.error && !query.data ? (
        <LoadError error={query.error} onRetry={() => query.refetch()} compact />
      ) : query.isPending ? (
        <p role="status" className="p-2 text-[11px] text-muted-foreground">{t.common.loading}</p>
      ) : query.data.items.length === 0 ? (
        <p className="p-2 text-[11px] text-muted-foreground">{t.review.historyEmpty}</p>
      ) : (
        <div className="mt-2 flex flex-col gap-3">
          <ol aria-label={t.review.history} className="flex flex-col gap-3 border-s border-border ps-3 text-[11px]">
            {query.data.items.map((event) => (
              <li key={event.id}>
                <p className="font-semibold text-foreground">
                  {t.historyType[event.type]} · {t.review.version} {event.version}
                </p>
                <p className="text-muted-foreground">
                  {event.actor?.fullName ?? t.review.system} · {when(event.createdAt)}
                </p>
                {event.changedFields.length > 0 ? (
                  <p className="text-muted-foreground">
                    {t.review.changed}: {event.changedFields.map(fieldName).join(locale === "ar" ? "، " : ", ")}
                  </p>
                ) : null}
                {event.note ? <p dir="auto" className="text-foreground/80">{event.note}</p> : null}
              </li>
            ))}
          </ol>
          <Pager page={page} totalPages={query.data.pagination.totalPages} onChange={setPage} />
        </div>
      )}
    </div>
  );
}

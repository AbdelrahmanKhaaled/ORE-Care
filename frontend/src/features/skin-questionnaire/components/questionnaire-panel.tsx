"use client";

import * as React from "react";
import { EyeIcon } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { ModalDialog } from "@/design-system/components/modals";
import { FormAlert, LoadError } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText, isStaleError } from "@/features/product-intelligence/utils/state";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import {
  discardQuestionnaireDraft,
  getQuestionnairePreview,
  getQuestionnaireState,
  getQuestionnaireVersion,
  getQuestionnaireVersions,
  publishQuestionnaire,
  saveQuestionnaireDraft,
} from "@/services/api/skin-questionnaire.api";
import type { QuestionnaireConfig, QuestionnaireState } from "@/types/skin-questionnaire";
import { QUESTIONNAIRE_COPY } from "../copy";
import { QuestionnaireEditor } from "./questionnaire-editor";

const keys = adminKeys.skinQuestionnaire;

export function useQuestionnaireCopy() {
  const { locale } = useIntelligenceLanguage();
  return QUESTIONNAIRE_COPY[locale];
}

/** The published questionnaire and the one draft that admins prepare together. */
export function QuestionnairePanel() {
  const query = useQuery({ queryKey: keys.state(), queryFn: getQuestionnaireState });
  const { t } = useIntelligenceLanguage();
  if (query.error && !query.data) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p>;
  return <Workspace state={query.data} />;
}

function Workspace({ state }: { state: QuestionnaireState }) {
  const { t, locale, when } = useIntelligenceLanguage();
  const copy = useQuestionnaireCopy();
  const canManage = useCan("skin_questionnaire.manage");
  const client = useQueryClient();
  /** Unsaved changes, with the draft revision they were based on. A refresh in the background never replaces them. */
  const [edited, setEdited] = React.useState<{ config: QuestionnaireConfig; revision: number } | null>(null);
  const [confirming, setConfirming] = React.useState<"publish" | "discard" | null>(null);
  /** `0` previews the draft. */
  const [previewing, setPreviewing] = React.useState<number | null>(null);

  const { current, draft } = state;
  const config = edited?.config ?? draft?.config ?? current.config;
  const revision = edited?.revision ?? draft?.revision ?? 0;

  const change = useMutation({
    mutationFn: (action: "save" | "publish" | "discard") =>
      action === "save" ? saveQuestionnaireDraft(revision, config) : action === "publish" ? publishQuestionnaire(revision) : discardQuestionnaireDraft(revision),
    onSuccess: (next, action) => {
      client.setQueryData(keys.state(), next);
      void client.invalidateQueries({ queryKey: keys.preview() });
      if (action === "publish") void client.invalidateQueries({ queryKey: keys.versions() });
      setEdited(null);
      setConfirming(null);
      notifySuccess(action === "save" ? copy.saved : action === "publish" ? copy.published : copy.discarded);
    },
    onError: () => setConfirming(null),
  });
  const stale = isStaleError(change.error);
  const loadLatest = async () => {
    await client.invalidateQueries({ queryKey: keys.all });
    setEdited(null);
    change.reset();
  };

  return (
    <div className="flex flex-col gap-5">
      <SurfaceCard className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">{copy.intro}</p>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1.5 text-xs">
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge variant="active">{copy.current(current.version)}</StatusBadge>
              <span className="text-muted-foreground">{current.publishedAt ? copy.publishedOn(when(current.publishedAt), current.publishedBy?.fullName ?? null) : copy.initial}</span>
            </span>
            <span className="flex flex-wrap items-center gap-2">
              {draft ? <StatusBadge variant="pending">{copy.draft}</StatusBadge> : null}
              <span className="text-muted-foreground">{draft ? copy.draftSaved(when(draft.updatedAt), draft.updatedBy?.fullName ?? null) : canManage ? copy.noDraft : null}</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <BrandButton variant="outline" size="sm" leftIcon={<EyeIcon className="size-3.5" aria-hidden="true" />} onClick={() => setPreviewing(0)}>
              {copy.preview}
            </BrandButton>
            {canManage ? (
              <>
                {draft && !edited ? <BrandButton variant="outline" size="sm" disabled={change.isPending} onClick={() => setConfirming("discard")}>{copy.discard}</BrandButton> : null}
                {edited ? (
                  <>
                    <BrandButton variant="outline" size="sm" disabled={change.isPending} onClick={() => { setEdited(null); change.reset(); }}>{copy.undo}</BrandButton>
                    <BrandButton size="sm" isLoading={change.isPending} onClick={() => change.mutate("save")}>{copy.save}</BrandButton>
                  </>
                ) : null}
                <BrandButton size="sm" variant={edited ? "outline" : "primary"} disabled={!draft || Boolean(edited) || change.isPending} title={edited ? copy.publishHint : undefined} onClick={() => setConfirming("publish")}>
                  {copy.publish}
                </BrandButton>
              </>
            ) : null}
          </div>
        </div>
        {canManage ? null : <FormAlert tone="info">{copy.readOnly}</FormAlert>}
        {edited ? <FormAlert tone="info">{copy.unsaved}</FormAlert> : null}
        {change.error ? (
          <FormAlert>
            {errorText(change.error, t, locale)}
            {stale ? (
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <BrandButton variant="outline" size="xs" onClick={() => void loadLatest()}>{copy.loadLatest}</BrandButton>
                {edited ? copy.staleHint : null}
              </span>
            ) : null}
          </FormAlert>
        ) : null}
      </SurfaceCard>

      <QuestionnaireEditor config={config} rules={state.questions} readOnly={!canManage || change.isPending} onChange={(next) => setEdited({ config: next, revision })} />
      <Versions onView={setPreviewing} />

      {confirming ? (
        <ModalDialog
          isOpen
          onClose={() => setConfirming(null)}
          title={confirming === "publish" ? copy.confirmPublishTitle : copy.confirmDiscardTitle}
          closeLabel={t.common.close}
          footer={
            <>
              <BrandButton variant="outline" size="sm" disabled={change.isPending} onClick={() => setConfirming(null)}>{t.common.cancel}</BrandButton>
              <BrandButton size="sm" isLoading={change.isPending} onClick={() => change.mutate(confirming)}>{confirming === "publish" ? copy.publish : copy.discard}</BrandButton>
            </>
          }
        >
          <p className="text-xs text-foreground">{confirming === "publish" ? copy.confirmPublish(current.version + 1) : copy.confirmDiscard}</p>
        </ModalDialog>
      ) : null}
      {previewing !== null ? <PreviewDialog version={previewing} onClose={() => setPreviewing(null)} /> : null}
    </div>
  );
}

function Versions({ onView }: { onView: (version: number) => void }) {
  const { when } = useIntelligenceLanguage();
  const copy = useQuestionnaireCopy();
  const query = useQuery({ queryKey: keys.versions(), queryFn: getQuestionnaireVersions });
  const titleId = React.useId();
  return (
    <SurfaceCard className="flex flex-col gap-3">
      <h2 id={titleId} className="text-sm font-semibold text-foreground">{copy.history}</h2>
      {query.error && !query.data ? <LoadError compact error={query.error} onRetry={() => query.refetch()} /> : null}
      <ul aria-labelledby={titleId} className="flex flex-col divide-y divide-border/60">
        {query.data?.map((item) => (
          <li key={item.version} className="flex items-center justify-between gap-3 py-2 text-xs">
            <span>
              <bdi className="font-semibold">{copy.previewVersion(item.version)}</bdi>
              <bdi className="ms-2 text-muted-foreground">{copy.publishedOn(when(item.publishedAt), item.publishedBy?.fullName ?? null)}</bdi>
            </span>
            <BrandButton variant="outline" size="xs" aria-label={copy.view(item.version)} onClick={() => onView(item.version)}>
              <EyeIcon className="size-3" aria-hidden="true" />
            </BrandButton>
          </li>
        ))}
      </ul>
    </SurfaceCard>
  );
}

function PreviewDialog({ version, onClose }: { version: number; onClose: () => void }) {
  const { t, locale } = useIntelligenceLanguage();
  const copy = useQuestionnaireCopy();
  const query = useQuery({
    queryKey: version === 0 ? keys.preview() : keys.version(version),
    queryFn: () => (version === 0 ? getQuestionnairePreview() : getQuestionnaireVersion(version)),
  });
  const ar = locale === "ar";
  const title = (item: { titleEn: string; titleAr: string }) => (ar ? item.titleAr : item.titleEn);
  const description = (item: { descriptionEn: string | null; descriptionAr: string | null }) => (ar ? item.descriptionAr : item.descriptionEn);
  const label = (item: { labelEn: string; labelAr: string }) => (ar ? item.labelAr : item.labelEn);
  const definition = query.data;
  const questions = definition?.screens.flatMap((screen) => screen.questions) ?? [];

  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      title={version === 0 ? copy.previewTitle : copy.previewVersion(version)}
      description={version === 0 && definition ? (definition.isDraft ? copy.previewDraft : copy.previewPublished) : undefined}
      maxWidth="2xl"
      closeLabel={t.common.close}
      footer={<BrandButton variant="outline" size="sm" onClick={onClose}>{t.common.close}</BrandButton>}
    >
      {query.error && !definition ? (
        <LoadError compact error={query.error} onRetry={() => query.refetch()} />
      ) : !definition ? (
        <p role="status" className="text-xs text-muted-foreground">{t.common.loading}</p>
      ) : (
        <ol className="flex flex-col gap-4">
          {definition.screens.filter((screen) => screen.questions.length > 0).map((screen, index) => (
            <li key={screen.key} className="flex flex-col gap-3 rounded-xl border border-border p-4">
              <div>
                <h3 className="text-sm font-bold text-foreground">{index + 1}. {title(screen)}</h3>
                {description(screen) ? <p className="text-xs text-muted-foreground">{description(screen)}</p> : null}
              </div>
              {screen.questions.map((question) => {
                const condition = question.visibleWhen;
                const source = condition && questions.find((item) => item.key === condition.question);
                return (
                  <div key={question.key} className="flex flex-col gap-1.5 text-xs">
                    <p className="font-semibold text-foreground">
                      {title(question)} <span className="font-normal text-muted-foreground">({question.required ? copy.required : copy.optional})</span>
                    </p>
                    {description(question) ? <p className="text-muted-foreground">{description(question)}</p> : null}
                    {condition && source ? (
                      <p className="text-muted-foreground">
                        {copy.conditionText(title(source), source.options.filter((option) => condition.in.includes(option.code)).map(label).join(ar ? "، " : ", "))}
                      </p>
                    ) : null}
                    {question.options.length > 0 ? (
                      <ul className="flex flex-wrap gap-1.5">
                        {question.options.map((option) => (
                          <li key={option.value} className="rounded-full border border-border px-2.5 py-1">
                            {label(option)}
                            {option.adultsOnly ? <span className="ms-1 text-[10px] text-muted-foreground">({copy.adults})</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                );
              })}
            </li>
          ))}
          <li className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-4 text-xs">
            <h3 className="font-bold text-foreground">{copy.notice}</h3>
            <p className="whitespace-pre-line text-foreground">{ar ? definition.notice.textAr : definition.notice.textEn}</p>
            <p className="text-muted-foreground">{copy.noticeHint}</p>
          </li>
        </ol>
      )}
    </ModalDialog>
  );
}

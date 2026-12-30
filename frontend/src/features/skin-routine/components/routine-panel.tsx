"use client";

import * as React from "react";
import { EyeIcon } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { ModalDialog } from "@/design-system/components/modals";
import { TextField } from "@/features/product-intelligence/components/library-shared";
import { FormAlert, LoadError } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText, isStaleError } from "@/features/product-intelligence/utils/state";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { getRoutineTemplate, getRoutineTemplateVersion, getRoutineTemplateVersions, saveRoutineTemplate } from "@/services/api/skin-routine.api";
import type { RoutineTemplate, RoutineTemplateState } from "@/types/skin-routine";
import { ROUTINE_COPY } from "../copy";
import { RoutinePreviewPanel } from "./routine-preview";
import { RoutineSettingsForm } from "./routine-settings-form";
import { TemplateEditor } from "./template-editor";

const keys = adminKeys.skinRoutine;
const useRoutineCopy = () => ROUTINE_COPY[useIntelligenceLanguage().locale];

/** The structure of customers' routines, a trial run and earlier versions. */
export function RoutinePanel() {
  const query = useQuery({ queryKey: keys.state(), queryFn: getRoutineTemplate });
  const { t } = useIntelligenceLanguage();
  if (query.error && !query.data) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p>;
  return <Workspace state={query.data} />;
}

function Workspace({ state }: { state: RoutineTemplateState }) {
  const { t, locale, when } = useIntelligenceLanguage();
  const copy = useRoutineCopy();
  const canPublish = useCan("skin_routine.publish");
  const client = useQueryClient();
  /** Unsaved changes with the version they were based on. A refresh in the background never replaces them. */
  const [edited, setEdited] = React.useState<{ config: RoutineTemplate; version: number } | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [viewing, setViewing] = React.useState<number | null>(null);
  const { current } = state;
  const config = edited?.config ?? current.config;

  const publish = useMutation({
    mutationFn: () => saveRoutineTemplate(edited!.version, edited!.config, note?.trim() || null),
    onSuccess: (next) => {
      client.setQueryData(keys.state(), next);
      void client.invalidateQueries({ queryKey: keys.versions() });
      setEdited(null);
      notifySuccess(copy.published);
    },
    onSettled: () => setNote(null),
  });
  const loadLatest = async () => {
    await client.invalidateQueries({ queryKey: keys.all });
    setEdited(null);
    publish.reset();
  };

  return (
    <div className="flex flex-col gap-5">
      <SurfaceCard className="flex flex-col gap-4">
        <p className="text-xs text-muted-foreground">{copy.intro}</p>
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge variant="active">{copy.current(current.version)}</StatusBadge>
            <span className="text-muted-foreground">{current.createdBy ? copy.savedOn(when(current.createdAt), current.createdBy.fullName) : copy.initial}</span>
          </span>
          {canPublish ? (
            <span className="flex flex-wrap gap-2">
              {edited ? <BrandButton variant="outline" size="sm" disabled={publish.isPending} onClick={() => { setEdited(null); publish.reset(); }}>{copy.undo}</BrandButton> : null}
              <BrandButton size="sm" disabled={!edited || publish.isPending} onClick={() => setNote("")}>{copy.publish}</BrandButton>
            </span>
          ) : null}
        </div>
        {canPublish ? null : <FormAlert tone="info">{copy.readOnly}</FormAlert>}
        {edited ? <FormAlert tone="info">{copy.unsaved}</FormAlert> : null}
        {publish.error ? (
          <FormAlert>
            {errorText(publish.error, t, locale)}
            {isStaleError(publish.error) ? (
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <BrandButton variant="outline" size="xs" onClick={() => void loadLatest()}>{copy.loadLatest}</BrandButton>
                {copy.staleHint}
              </span>
            ) : null}
          </FormAlert>
        ) : null}
      </SurfaceCard>

      <RoutineSettingsForm />
      <TemplateEditor config={config} steps={state.steps} maxSteps={state.limits.stepsPerPeriod} readOnly={!canPublish || publish.isPending} onChange={(next) => setEdited({ config: next, version: edited?.version ?? current.version })} />
      <RoutinePreviewPanel unsaved={edited?.config ?? null} weights={state.weights} />
      <Versions onView={setViewing} />

      {note !== null ? (
        <ModalDialog
          isOpen
          onClose={() => setNote(null)}
          title={copy.confirmTitle}
          closeLabel={t.common.close}
          footer={
            <>
              <BrandButton variant="outline" size="sm" disabled={publish.isPending} onClick={() => setNote(null)}>{t.common.cancel}</BrandButton>
              <BrandButton size="sm" isLoading={publish.isPending} onClick={() => publish.mutate()}>{copy.publish}</BrandButton>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <p className="text-xs text-foreground">{copy.confirm(edited!.version + 1)}</p>
            <TextField label={copy.note} maxLength={500} value={note} onChange={setNote} />
          </div>
        </ModalDialog>
      ) : null}
      {viewing !== null ? <VersionDialog version={viewing} state={state} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

function Versions({ onView }: { onView: (version: number) => void }) {
  const { when } = useIntelligenceLanguage();
  const copy = useRoutineCopy();
  const query = useQuery({ queryKey: keys.versions(), queryFn: getRoutineTemplateVersions });
  const titleId = React.useId();
  return (
    <SurfaceCard className="flex flex-col gap-3">
      <h2 id={titleId} className="text-sm font-semibold text-foreground">{copy.history}</h2>
      {query.error && !query.data ? <LoadError compact error={query.error} onRetry={() => query.refetch()} /> : null}
      <ul aria-labelledby={titleId} className="flex flex-col divide-y divide-border/60">
        {query.data?.map((item) => (
          <li key={item.version} className="flex items-center justify-between gap-3 py-2 text-xs">
            <span>
              <bdi className="font-semibold">{copy.versionTitle(item.version)}</bdi>
              <bdi className="ms-2 text-muted-foreground">{item.createdBy ? copy.savedOn(when(item.createdAt), item.createdBy.fullName) : copy.initial}</bdi>
              {item.createdBy && item.note ? <bdi className="block text-muted-foreground">{item.note}</bdi> : null}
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

function VersionDialog({ version, state, onClose }: { version: number; state: RoutineTemplateState; onClose: () => void }) {
  const { t } = useIntelligenceLanguage();
  const copy = useRoutineCopy();
  const query = useQuery({ queryKey: keys.version(version), queryFn: () => getRoutineTemplateVersion(version) });
  return (
    <ModalDialog isOpen onClose={onClose} title={copy.versionTitle(version)} maxWidth="4xl" closeLabel={t.common.close} footer={<BrandButton variant="outline" size="sm" onClick={onClose}>{t.common.close}</BrandButton>}>
      {query.error && !query.data ? (
        <LoadError compact error={query.error} onRetry={() => query.refetch()} />
      ) : !query.data ? (
        <p role="status" className="text-xs text-muted-foreground">{t.common.loading}</p>
      ) : (
        <TemplateEditor config={query.data.config} steps={state.steps} maxSteps={state.limits.stepsPerPeriod} readOnly onChange={() => undefined} />
      )}
    </ModalDialog>
  );
}

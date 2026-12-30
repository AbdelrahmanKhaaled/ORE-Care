"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormField } from "@/components/shared/form-fields";
import { useCan } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { FormAlert, LoadError, NumberInput } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText, isStaleError } from "@/features/product-intelligence/utils/state";
import { INTELLIGENCE_COPY } from "@/features/skin-intelligence/copy";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { getRoutineSettings, saveRoutineSettings } from "@/services/api/skin-routine.api";
import type { RoutineConfig, RoutineSettings } from "@/types/skin-routine";

/** The same limits as the server. */
const LIMITS = { changesPerDay: [5, 200], reminderMaxDelayMinutes: [15, 180] } as const satisfies Record<keyof RoutineConfig, readonly [number, number]>;
const FIELDS = Object.keys(LIMITS) as Array<keyof RoutineConfig>;
type Draft = Record<keyof RoutineConfig, number | null>;
const isValid = (key: keyof RoutineConfig, value: number | null) => value !== null && Number.isInteger(value) && value >= LIMITS[key][0] && value <= LIMITS[key][1];

export function RoutineSettingsForm() {
  const canView = useCan("settings.view");
  return canView ? <Settings /> : null;
}

function Settings() {
  const { t } = useIntelligenceLanguage();
  const query = useQuery({ queryKey: adminKeys.skinRoutine.settings(), queryFn: getRoutineSettings });
  if (query.error && !query.data) return <LoadError compact error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p>;
  return <Form state={query.data} />;
}

function Form({ state }: { state: RoutineSettings }) {
  const { t, locale, when } = useIntelligenceLanguage();
  const copy = INTELLIGENCE_COPY[locale].routine;
  const canUpdate = useCan("settings.update");
  const client = useQueryClient();
  const id = React.useId();
  /** Unsaved values with the version they were based on, so that a refresh in the background never replaces them. */
  const [edited, setEdited] = React.useState<{ values: Draft; version: number } | null>(null);
  const values: Draft = edited?.values ?? state.config;
  const save = useMutation({
    mutationFn: () => saveRoutineSettings(edited!.version, edited!.values as RoutineConfig),
    onSuccess: (next) => {
      client.setQueryData(adminKeys.skinRoutine.settings(), next);
      setEdited(null);
      notifySuccess(copy.savedToast);
    },
  });
  const loadLatest = async () => {
    await client.invalidateQueries({ queryKey: adminKeys.skinRoutine.settings() });
    setEdited(null);
    save.reset();
  };
  return (
    <SurfaceCard>
      <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4 text-xs">
        <div>
          <h2 id={`${id}-title`} className="text-sm font-semibold text-foreground">{copy.settingsTitle}</h2>
          <p className="text-muted-foreground">{copy.settingsHint}</p>
          {state.updatedAt ? <p className="text-muted-foreground"><bdi>{when(state.updatedAt)}{state.updatedBy ? ` · ${state.updatedBy.fullName}` : ""}</bdi></p> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((key) => (
            <FormField key={key} id={`${id}-${key}`} label={key === "changesPerDay" ? copy.changesPerDay : copy.reminderMaxDelay} error={isValid(key, values[key]) ? undefined : copy.between(LIMITS[key][0], LIMITS[key][1])}>
              <NumberInput id={`${id}-${key}`} min={LIMITS[key][0]} max={LIMITS[key][1]} value={values[key]} disabled={!canUpdate || save.isPending} onChange={(value) => setEdited({ values: { ...values, [key]: value }, version: edited?.version ?? state.version })} />
            </FormField>
          ))}
        </div>
        {save.error ? (
          <FormAlert>
            {isStaleError(save.error) ? <span className="flex flex-wrap items-center gap-2">{copy.stale409}<BrandButton variant="outline" size="xs" onClick={() => void loadLatest()}>{copy.load}</BrandButton></span> : errorText(save.error, t, locale)}
          </FormAlert>
        ) : null}
        {canUpdate ? <div><BrandButton size="sm" isLoading={save.isPending} disabled={!edited || !FIELDS.every((key) => isValid(key, values[key]))} onClick={() => save.mutate()}>{copy.save}</BrandButton></div> : null}
      </section>
    </SurfaceCard>
  );
}

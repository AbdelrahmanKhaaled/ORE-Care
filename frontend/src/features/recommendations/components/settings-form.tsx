"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { FormField, describedBy } from "@/components/shared/form-fields";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { CheckboxField, FormAlert, NumberInput } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText, isStaleError } from "@/features/product-intelligence/utils/state";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { saveRecommendationSettings } from "@/services/api/recommendations.api";
import { isApiError } from "@/types/api-error";
import { SECTIONS, type RecommendationConfig, type RecommendationSettings, type Signal } from "@/types/recommendations";
import { RECOMMENDATIONS_COPY } from "../copy";
import { RecommendationPreviewPanel } from "./recommendation-preview";

const keys = adminKeys.recommendations;
const SIGNALS: Signal[] = ["profile", "similarity", "behaviour", "popularity", "priority"];

/** Reads and changes a nested value by its path, e.g. "weights.profile": the same path the API uses in its messages. */
const valueAt = (config: RecommendationConfig, path: string) => path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], config);
const withValue = (config: RecommendationConfig, path: string, value: unknown): RecommendationConfig => {
  const next = structuredClone(config);
  const parts = path.split(".");
  const parent = parts.slice(0, -1).reduce<Record<string, unknown>>((target, key) => target[key] as Record<string, unknown>, next as unknown as Record<string, unknown>);
  parent[parts.at(-1)!] = value;
  return next;
};
/** An emptied number is null until something is entered; nothing can be saved or tried until then. */
const hasEmpty = (value: unknown): boolean => value === null || (typeof value === "object" && Object.values(value as object).some(hasEmpty));

export function SettingsForm({ state }: { state: RecommendationSettings }) {
  const { t, locale, when } = useIntelligenceLanguage();
  const copy = RECOMMENDATIONS_COPY[locale];
  const canUpdate = useCan("settings.update");
  const client = useQueryClient();
  /** Unsaved changes with the version they were based on. A refresh in the background never replaces them. */
  const [edited, setEdited] = React.useState<{ config: RecommendationConfig; version: number } | null>(null);
  const config = edited?.config ?? state.config;
  const save = useMutation({
    mutationFn: () => saveRecommendationSettings(edited!.version, edited!.config),
    onSuccess: (next) => {
      client.setQueryData(keys.settings(), next);
      setEdited(null);
      notifySuccess(copy.saved);
    },
  });
  const change = (next: RecommendationConfig) => {
    save.reset();
    setEdited({ config: next, version: edited?.version ?? state.version });
  };
  const loadLatest = async () => {
    await client.invalidateQueries({ queryKey: keys.settings() });
    setEdited(null);
    save.reset();
  };
  const sum = SIGNALS.reduce((total, signal) => total + (config.weights[signal] ?? 0), 0);
  const valid = sum === 100 && !hasEmpty(config);
  const locked = !canUpdate || save.isPending;
  const messages = new Map((isApiError(save.error) ? save.error.errors : []).map((error): [string, string] => [error.path.replace(/^config\./, ""), error.message]));
  const number = (path: string, label: string, options: { max: number; min?: number; step?: string }) => (
    <NumberField key={path} label={label} value={valueAt(config, path) as number | null} error={valueAt(config, path) === null ? copy.requiredNumber : messages.get(path)} disabled={locked} onChange={(value) => change(withValue(config, path, value))} {...options} />
  );
  const check = (path: string, label: string, hint?: string) => (
    <CheckboxField key={path} label={label} hint={hint} disabled={locked} checked={valueAt(config, path) as boolean} onChange={(value) => change(withValue(config, path, value))} />
  );

  return (
    <>
      <SurfaceCard className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{copy.settingsTitle}</h2>
            <p className="text-muted-foreground">{state.updatedAt ? copy.savedOn(when(state.updatedAt), state.updatedBy?.fullName ?? null) : copy.defaults}</p>
          </div>
          {canUpdate ? (
            <span className="flex flex-wrap gap-2">
              <BrandButton variant="ghost" size="sm" disabled={save.isPending} onClick={() => change(structuredClone(state.defaults))}>{copy.restore}</BrandButton>
              {edited ? <BrandButton variant="outline" size="sm" disabled={save.isPending} onClick={() => { setEdited(null); save.reset(); }}>{copy.undo}</BrandButton> : null}
              <BrandButton size="sm" isLoading={save.isPending} disabled={!edited || !valid} onClick={() => save.mutate()}>{copy.save}</BrandButton>
            </span>
          ) : null}
        </div>
        {canUpdate ? null : <FormAlert tone="info">{copy.readOnly}</FormAlert>}
        {edited ? <FormAlert tone="info">{copy.unsaved}</FormAlert> : null}
        {save.error ? (
          <FormAlert>
            {errorText(save.error, t, locale)}
            {isStaleError(save.error) ? (
              <span className="mt-2 flex flex-wrap items-center gap-2">
                <BrandButton variant="outline" size="xs" onClick={() => void loadLatest()}>{copy.loadLatest}</BrandButton>
                {copy.staleHint}
              </span>
            ) : null}
          </FormAlert>
        ) : null}

        <Group title={copy.sectionsTitle} hint={copy.sectionsHint}>
          <div className="grid gap-3 sm:grid-cols-2">{SECTIONS.map((section) => check(`sections.${section}`, copy.sections[section]))}</div>
        </Group>
        <Group title={copy.weightsTitle} hint={copy.weightsHint(state.limits.maxPriorityWeight)}>
          <Numbers>{SIGNALS.map((signal) => number(`weights.${signal}`, copy.signals[signal], { min: signal === "popularity" ? 1 : 0, max: signal === "priority" ? state.limits.maxPriorityWeight : 100 }))}</Numbers>
          <p role="status" className={sum === 100 ? "text-xs text-muted-foreground" : "text-xs font-medium text-destructive"}>{copy.total(sum)}{sum === 100 ? null : <> · {copy.weightsError}</>}</p>
        </Group>
        <Group title={copy.pointsTitle} hint={copy.pointsHint}>
          <Numbers>{(["purchase", "cart", "wishlist", "positiveRating", "repeatedView", "search", "view"] as const).map((key) => number(`eventPoints.${key}`, copy.points[key], { max: 20, step: "0.5" }))}</Numbers>
        </Group>
        <Group title={copy.timeTitle} hint={copy.timeHint}>
          <Numbers>
            {number("halfLifeDays.browsing", copy.browsing, { min: 1, max: 90 })}
            {number("halfLifeDays.intent", copy.intent, { min: 1, max: 180 })}
            {number("halfLifeDays.purchase", copy.purchaseTime, { min: 7, max: 730 })}
          </Numbers>
          <Numbers>
            {number("notInterestedDays", copy.notInterestedDays, { min: 1, max: 365 })}
            {number("popularityWindowDays", copy.popularityWindowDays, { min: 7, max: 365 })}
          </Numbers>
        </Group>
        <Group title={copy.togetherTitle} hint={copy.togetherHint}>
          <Numbers>
            {number("boughtTogether.minOrders", copy.minOrders, { min: 2, max: 1000 })}
            {number("boughtTogether.minCustomers", copy.minCustomers, { min: 2, max: 1000 })}
            {number("boughtTogether.minLift", copy.minLift, { min: 1, max: 100, step: "0.1" })}
          </Numbers>
        </Group>
        <Group title={copy.limitsTitle}>
          <Numbers>
            {number("limits.candidates", copy.candidates, { min: 50, max: 500 })}
            {number("limits.itemsPerSection", copy.itemsPerSection, { min: 4, max: 20 })}
          </Numbers>
        </Group>
        <Group title={copy.retentionTitle}>
          <Numbers>{number("retention.days", copy.retentionDays, { min: 30, max: 730 })}</Numbers>
          {check("retention.deleteExpired", copy.deleteExpired, copy.deleteExpiredHint)}
        </Group>
      </SurfaceCard>
      <RecommendationPreviewPanel unsaved={edited && valid ? edited.config : null} disabled={edited !== null && !valid} />
    </>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-border pt-4">
      <div>
        <h3 id={id} className="text-xs font-semibold text-foreground">{title}</h3>
        {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

const Numbers = ({ children }: { children: React.ReactNode }) => <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>;

function NumberField({ label, error, ...input }: { label: string; error?: string; value: number | null; min?: number; max: number; step?: string; disabled: boolean; onChange: (value: number | null) => void }) {
  const id = React.useId();
  return (
    <FormField id={id} label={label} error={error}>
      <NumberInput {...describedBy(id, error)} min={0} {...input} />
    </FormField>
  );
}

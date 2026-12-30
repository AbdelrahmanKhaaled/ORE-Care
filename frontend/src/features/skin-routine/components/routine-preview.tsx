"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { FormAlert, IngredientNamesProvider } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText } from "@/features/product-intelligence/utils/state";
import { previewRoutine } from "@/services/api/skin-routine.api";
import type { PreviewProfile, RoutinePreview, RoutineTemplate, ScoreSignal } from "@/types/skin-routine";
import { SCENARIOS, ScenarioPicker } from "@/features/skin-intelligence/components/preview-scenarios";
import { INTELLIGENCE_COPY } from "@/features/skin-intelligence/copy";
import { ROUTINE_COPY } from "../copy";
import { EMPTY_PREVIEW_PROFILE, PreviewProfileFields } from "./preview-profile-fields";

/** Runs the real rules for a made-up customer, with the unsaved structure when there is one. */
export function RoutinePreviewPanel({ unsaved, weights }: { unsaved: RoutineTemplate | null; weights: Record<ScoreSignal, number> }) {
  return (
    <IngredientNamesProvider>
      <PreviewForm unsaved={unsaved} weights={weights} />
    </IngredientNamesProvider>
  );
}

function PreviewForm({ unsaved, weights }: { unsaved: RoutineTemplate | null; weights: Record<ScoreSignal, number> }) {
  const { t, locale } = useIntelligenceLanguage();
  const copy = ROUTINE_COPY[locale];
  const [profile, setProfile] = React.useState(EMPTY_PREVIEW_PROFILE);
  const run = useMutation({ mutationFn: () => previewRoutine(profile, unsaved ?? undefined) });
  const set = (change: Partial<PreviewProfile>) => setProfile((current) => ({ ...current, ...change }));
  const titleId = React.useId();

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <section aria-labelledby={titleId} className="flex flex-col gap-4">
        <div>
          <h2 id={titleId} className="text-sm font-semibold text-foreground">{copy.tryTitle}</h2>
          <p className="text-xs text-muted-foreground">{copy.tryHint}</p>
        </div>
        <ScenarioPicker keys={["profileOnly", "generalCare", "budget", "allergyUnknown", "declined"]} onPick={(key) => { setProfile(SCENARIOS[key].profile!); run.reset(); }} />
        <PreviewProfileFields forRoutine profile={profile} onChange={set} />
        <div>
          <BrandButton size="sm" isLoading={run.isPending} onClick={() => run.mutate()}>{copy.run}</BrandButton>
        </div>
        {run.error ? <FormAlert>{errorText(run.error, t, locale)}</FormAlert> : null}
        <div aria-live="polite">{run.data ? <Result result={run.data} weights={weights} /> : null}</div>
      </section>
    </SurfaceCard>
  );
}

function Result({ result, weights }: { result: RoutinePreview; weights: Record<ScoreSignal, number> }) {
  const { locale, nameOf } = useIntelligenceLanguage();
  const copy = ROUTINE_COPY[locale];
  const ar = locale === "ar";
  const signals = Object.keys(weights) as ScoreSignal[];
  const text = (item: { textEn: string; textAr: string | null }) => (ar ? item.textAr : null) ?? item.textEn;
  const money = `${result.estimatedCost.toFixed(2)} ${result.currency}`;

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4 text-xs">
      <p className="flex flex-wrap items-center gap-2 text-muted-foreground"><StatusBadge variant="draft">{INTELLIGENCE_COPY[locale].scenarios.synthetic}</StatusBadge>{result.templateVersion === null ? copy.triedUnsaved : copy.versionTitle(result.templateVersion)}</p>
      <FormAlert tone={result.outcome === "COMPLETE" ? "info" : "warning"}>{copy.outcome[result.outcome]}{result.blockedBy.length > 0 ? `: ${result.blockedBy.map(text).join(ar ? "، " : ", ")}` : ""}</FormAlert>
      {result.outcome === "BLOCKED" ? null : <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        <span className="font-semibold text-foreground">{copy.cost(money)}</span>
        {result.carePath === "GENERAL_CARE" ? <span>{copy.generalCarePath}</span> : null}
      </p>}
      {result.truncated ? <FormAlert tone="warning">{copy.truncated}</FormAlert> : null}
      {result.outcome === "BLOCKED" ? null : <div className="grid items-start gap-5 xl:grid-cols-2">
        {(["MORNING", "NIGHT"] as const).map((period) => (
          <section key={period} aria-label={period === "MORNING" ? copy.morning : copy.evening} className="flex min-w-0 flex-col gap-3">
            <h3 className="text-sm font-semibold text-foreground">{period === "MORNING" ? copy.morning : copy.evening}</h3>
            <ol className="flex flex-col gap-3">
              {result.steps.filter((step) => step.period === period).map((step) => (
                <li key={step.code} aria-label={nameOf(step)} className="flex flex-col gap-2 rounded-xl border border-border/80 p-3">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                    {nameOf(step)}
                    {step.selected ? <span className="font-normal"><bdi>{nameOf(step.selected.product)}</bdi></span> : <StatusBadge variant={step.gap ? "pending" : "draft"} dot={false}>{step.gap ? text(step.gap) : copy.notNeeded}</StatusBadge>}
                  </p>
                  {step.selected ? <p className="text-muted-foreground">{step.selected.reasons.map(text).join(ar ? "، " : ", ")}</p> : null}
                  {step.selected?.cautions.map((caution) => <FormAlert key={caution.textEn} tone="warning">{text(caution)}</FormAlert>)}
                  {step.candidates.length > 0 ? (
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">{copy.passed(step.candidates.length)}</summary>
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full min-w-[520px] text-start text-[11px]">
                          <thead>
                            <tr className="text-muted-foreground">
                              <th scope="col" className="p-1.5 text-start">{copy.product}</th>
                              <th scope="col" className="p-1.5 text-start">{copy.score}</th>
                              {signals.map((signal) => <th key={signal} scope="col" className="p-1.5 text-start">{copy.signals[signal]}</th>)}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60">
                            {step.candidates.map(({ product, score, signals: values }) => (
                              <tr key={product.id}>
                                <th scope="row" className="p-1.5 text-start font-medium">{nameOf(product)}</th>
                                <td className="p-1.5 font-semibold tabular-nums">{score}</td>
                                {signals.map((signal) => <td key={signal} className="p-1.5 tabular-nums">{values[signal] === null ? "—" : Math.round(values[signal]! * weights[signal] * 10) / 10}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  ) : null}
                  {step.excluded.length > 0 ? (
                    <details>
                      <summary className="cursor-pointer text-muted-foreground">{copy.excluded(step.excluded.length)}</summary>
                      <ul className="mt-2 flex flex-col gap-1.5 text-[11px]">
                        {step.excluded.map(({ product, reasons }) => (
                          <li key={product.id}>
                            <bdi className="font-medium">{nameOf(product)}</bdi>: <span className="text-muted-foreground">{reasons.map((reason) => copy.exclusion[reason] ?? reason).join(ar ? "، " : ", ")}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>}
      <p className="text-[11px] text-muted-foreground">{copy.scoreHint(signals.map((signal) => `${copy.signals[signal]} ${weights[signal]}`).join(ar ? "، " : ", "))}</p>
    </div>
  );
}

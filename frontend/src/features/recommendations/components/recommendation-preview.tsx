"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { CheckboxField, FormAlert, IngredientNamesProvider, ProductPicker, RemoveButton, type PickedProduct } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText } from "@/features/product-intelligence/utils/state";
import { EMPTY_PREVIEW_PROFILE, PreviewProfileFields } from "@/features/skin-routine/components/preview-profile-fields";
import { previewRecommendations } from "@/services/api/recommendations.api";
import type { PreviewActivity, RecommendationConfig, RecommendationPreview, Signal } from "@/types/recommendations";
import { SCENARIOS, ScenarioPicker, type ScenarioKey } from "@/features/skin-intelligence/components/preview-scenarios";
import { INTELLIGENCE_COPY } from "@/features/skin-intelligence/copy";
import { RECOMMENDATIONS_COPY } from "../copy";

const ACTIVITIES = ["viewed", "wishlisted", "purchased", "notInterested"] as const satisfies ReadonlyArray<keyof PreviewActivity>;
const MAX_PRODUCTS = 20;

/** Runs the real ranking for a made-up customer, with the unsaved settings when there are any. */
export function RecommendationPreviewPanel({ unsaved, disabled }: { unsaved: RecommendationConfig | null; disabled: boolean }) {
  const { locale } = useIntelligenceLanguage();
  const copy = RECOMMENDATIONS_COPY[locale];
  const canViewProducts = useCan("products.view");
  const titleId = React.useId();
  return (
    <SurfaceCard>
      <section aria-labelledby={titleId} className="flex flex-col gap-4">
        <div>
          <h2 id={titleId} className="text-sm font-semibold text-foreground">{copy.tryTitle}</h2>
          <p className="text-xs text-muted-foreground">{copy.tryHint}</p>
        </div>
        {canViewProducts ? <IngredientNamesProvider><PreviewForm unsaved={unsaved} disabled={disabled} /></IngredientNamesProvider> : <FormAlert tone="info">{copy.needsProducts}</FormAlert>}
      </section>
    </SurfaceCard>
  );
}

function PreviewForm({ unsaved, disabled }: { unsaved: RecommendationConfig | null; disabled: boolean }) {
  const { t, locale, nameOf } = useIntelligenceLanguage();
  const copy = RECOMMENDATIONS_COPY[locale];
  const scenarios = INTELLIGENCE_COPY[locale].scenarios;
  const [viewer, setViewer] = React.useState<"CUSTOMER" | "GUEST">("CUSTOMER");
  const [addActivity, setAddActivity] = React.useState(false);
  const [hasProfile, setHasProfile] = React.useState(true);
  const [profile, setProfile] = React.useState(EMPTY_PREVIEW_PROFILE);
  const [activity, setActivity] = React.useState<Record<keyof PreviewActivity, PickedProduct[]>>({ viewed: [], wishlisted: [], purchased: [], notInterested: [] });
  const run = useMutation({
    mutationFn: () => {
      const ids = (key: keyof PreviewActivity) => activity[key].map((product) => product.id);
      return previewRecommendations({
        ...(unsaved && { config: unsaved }), viewer, profile: viewer === "CUSTOMER" && hasProfile ? profile : null,
        activity: { viewed: ids("viewed"), wishlisted: ids("wishlisted"), purchased: ids("purchased"), notInterested: ids("notInterested") },
      });
    },
  });
  const pick = (key: ScenarioKey) => {
    const scenario = SCENARIOS[key];
    setViewer(scenario.viewer);
    setHasProfile(scenario.profile !== null);
    setProfile(scenario.profile ?? EMPTY_PREVIEW_PROFILE);
    setAddActivity(key === "returning");
    if (key !== "returning") setActivity({ viewed: [], wishlisted: [], purchased: [], notInterested: [] });
    run.reset();
  };
  return (
    <>
      <ScenarioPicker keys={["guest", "newCustomer", "profileOnly", "returning", "declined", "allergyUnknown", "generalCare"]} onPick={pick} />
      {addActivity ? <FormAlert tone="info">{scenarios.returningHint}</FormAlert> : null}
      <CheckboxField label={scenarios.guest} checked={viewer === "GUEST"} onChange={(guest) => setViewer(guest ? "GUEST" : "CUSTOMER")} />
      {viewer === "CUSTOMER" ? <CheckboxField label={copy.withProfile} checked={hasProfile} onChange={setHasProfile} /> : null}
      {viewer === "CUSTOMER" && hasProfile ? <CheckboxField label={scenarios.declined} checked={profile.personalization === "DECLINED"} onChange={(declined) => setProfile((current) => ({ ...current, personalization: declined ? "DECLINED" : "GRANTED" }))} /> : null}
      {viewer === "CUSTOMER" && hasProfile ? <PreviewProfileFields profile={profile} onChange={(change) => setProfile((current) => ({ ...current, ...change }))} /> : null}
      {viewer === "GUEST" ? null : <div className="grid gap-4 md:grid-cols-2">
        {ACTIVITIES.map((key) => (
          <div key={key} role="group" aria-label={copy.activity[key]} className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-foreground">{copy.activity[key]}</span>
            {activity[key].length < MAX_PRODUCTS ? (
              <ProductPicker excluded={activity[key].map((product) => product.id)} onPick={(product) => setActivity((current) => ({ ...current, [key]: [...current[key], product] }))} />
            ) : null}
            <ul className="flex flex-wrap gap-2">
              {activity[key].map((product) => (
                <li key={product.id} className="flex items-center gap-1 rounded-full border border-border ps-3 text-xs">
                  <bdi>{nameOf(product)}</bdi>
                  <RemoveButton name={nameOf(product)} onClick={() => setActivity((current) => ({ ...current, [key]: current[key].filter((other) => other.id !== product.id) }))} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>}
      <div>
        <BrandButton size="sm" disabled={disabled} isLoading={run.isPending} onClick={() => run.mutate()}>{copy.run}</BrandButton>
      </div>
      {run.error ? <FormAlert>{errorText(run.error, t, locale)}</FormAlert> : null}
      <div aria-live="polite">{run.data ? <Result result={run.data} /> : null}</div>
    </>
  );
}

function Result({ result }: { result: RecommendationPreview }) {
  const { locale, nameOf } = useIntelligenceLanguage();
  const copy = RECOMMENDATIONS_COPY[locale];
  const ar = locale === "ar";
  const list = (items: string[]) => items.join(ar ? "، " : ", ");
  const signals = Object.keys(result.weights) as Signal[];
  const shown = result.result;
  const scenarios = INTELLIGENCE_COPY[locale].scenarios;
  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4 text-xs">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        <StatusBadge variant="draft">{scenarios.synthetic}</StatusBadge>
        <span>{scenarios.usedSettings(result.settingsVersion)}</span>
        <span>{scenarios.limits(result.limits.candidates, result.limits.itemsPerSection)}</span>
        {result.missing.length > 0 ? <span>{scenarios.missingLabel}: {list(result.missing.map((code) => scenarios.missing[code]))}</span> : null}
      </p>
      {result.fallback ? <FormAlert tone="info">{scenarios.fallback}</FormAlert> : null}
      {shown ? (
        <>
          <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
            {ar ? shown.titleAr : shown.titleEn}
            <StatusBadge variant={shown.personalized ? "active" : "draft"}>{shown.personalized ? copy.personal : copy.general}</StatusBadge>
          </p>
          <ol className="flex list-decimal flex-col gap-1.5 ps-5">
            {shown.items.map(({ product, reasons }) => (
              <li key={product.id}><bdi className="font-medium text-foreground">{nameOf(product)}</bdi>: <span className="text-muted-foreground">{list(reasons.map((reason) => (ar ? reason.textAr : reason.textEn)))}</span></li>
            ))}
          </ol>
        </>
      ) : <FormAlert tone="info">{copy.nothing}</FormAlert>}
      {result.candidateCount > 0 ? (
        <details>
          <summary className="cursor-pointer text-muted-foreground">{copy.ranked(result.candidateCount)}</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[620px] text-start text-[11px]">
              <thead>
                <tr className="text-muted-foreground">
                  <th scope="col" className="p-1.5 text-start">{copy.product}</th>
                  <th scope="col" className="p-1.5 text-start">{copy.score}</th>
                  {signals.map((signal) => <th key={signal} scope="col" className="p-1.5 text-start">{copy.signals[signal]} ({Math.round(result.weights[signal])})</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {result.candidates.map(({ product, score, signals: values }) => (
                  <tr key={product.id}>
                    <th scope="row" className="p-1.5 text-start font-medium">{nameOf(product)}</th>
                    <td className="p-1.5 font-semibold tabular-nums">{score.toFixed(1)}</td>
                    {signals.map((signal) => <td key={signal} className="p-1.5 tabular-nums">{(values[signal] * result.weights[signal]).toFixed(1)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">{copy.scoreHint}</p>
        </details>
      ) : null}
      {result.excludedCount > 0 ? (
        <details>
          <summary className="cursor-pointer text-muted-foreground">{copy.excluded(result.excludedCount)}</summary>
          <p className="mt-2 text-[11px] text-muted-foreground">{scenarios.reasons}: {list(result.excludedByReason.map(({ code, count }) => `${copy.exclusion[code] ?? code} (${count})`))}</p>
          <ul className="mt-2 flex flex-col gap-1.5 text-[11px]">
            {result.excluded.map(({ product, reasons }) => (
              <li key={product.id}><bdi className="font-medium">{nameOf(product)}</bdi>: <span className="text-muted-foreground">{list(reasons.map((reason) => copy.exclusion[reason] ?? reason))}</span></li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

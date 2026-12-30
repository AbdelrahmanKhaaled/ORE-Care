"use client";

import { useQuery } from "@tanstack/react-query";
import { StatusBadge } from "@/design-system/components/badges";
import { SurfaceCard } from "@/design-system/components/cards";
import { FormAlert, LoadError } from "@/features/product-intelligence/components/shared";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { adminKeys } from "@/lib/query-keys";
import { getRoutineCoverage } from "@/services/api/skin-routine.api";
import { ROUTINE_COPY } from "../copy";

/** How far the approved product data reaches: what is missing before customers can get complete routines. */
export function CoverageCard() {
  const { t, locale, nameOf } = useIntelligenceLanguage();
  const copy = ROUTINE_COPY[locale].coverage;
  const query = useQuery({ queryKey: adminKeys.skinRoutine.coverage(), queryFn: getRoutineCoverage });
  if (query.error && !query.data) return <LoadError compact error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data) return <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p>;
  const { steps, skinTypes, combinations, truncated, structures, templateVersion } = query.data;
  const separator = locale === "ar" ? "، " : ", ";
  const nameOfStep = new Map(steps.map((step) => [step.code, nameOf(step)]));
  const columns = [copy.classified, copy.ready, copy.inStock, copy.morning, copy.evening, copy.sensitive, copy.generalCare, ...skinTypes.map((type) => nameOf(type))];
  return (
    <SurfaceCard className="flex flex-col gap-4 text-xs">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{copy.title}</h2>
        <p className="text-muted-foreground">{copy.hint}</p>
      </div>
      <div>
        <h3 className="font-medium text-foreground">{copy.structures(templateVersion)}</h3>
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {structures.map(({ complexity, carePath, slots, gaps }) => (
            <li key={complexity + carePath} className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">{copy.structure[`${complexity}_${carePath}`]}</span>
              {gaps.length === 0 ? <StatusBadge variant="active">{copy.filled(slots.filter((slot) => slot.required).length)}</StatusBadge> : <StatusBadge variant="pending">{copy.gaps(gaps.map((gap) => `${nameOfStep.get(gap.code) ?? gap.code} (${gap.period === "MORNING" ? copy.morning : copy.evening})`).join(separator))}</StatusBadge>}
            </li>
          ))}
        </ul>
      </div>
      <ul className="flex flex-col gap-1.5">
        {skinTypes.map((type) => (
          <li key={type.id} className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{nameOf(type)}</span>
            {type.missingCoreSteps.length === 0 ? <StatusBadge variant="active">{copy.complete}</StatusBadge> : <StatusBadge variant="pending">{copy.missing(type.missingCoreSteps.map((code) => nameOfStep.get(code) ?? code).join(separator))}</StatusBadge>}
          </li>
        ))}
      </ul>
      <div className="overflow-x-auto">
        <table aria-label={copy.title} className="w-full min-w-[720px] text-start">
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className="p-1.5 text-start">{copy.step}</th>
              {columns.map((label, index) => <th key={index} scope="col" className="p-1.5 text-start">{label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {steps.map((step) => (
              <tr key={step.code}>
                <th scope="row" className="p-1.5 text-start font-medium">{nameOf(step)}{step.isCore ? ` (${ROUTINE_COPY[locale].core.toLowerCase()})` : ""}</th>
                {[step.classified, step.ready, step.readyInStock, step.morning, step.evening, step.sensitiveSkin, step.generalCare, ...step.skinTypes.map((type) => type.ready)].map((value, index) => <td key={index} className="p-1.5 tabular-nums">{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer text-muted-foreground">{copy.whyTitle}</summary>
        <div className="mt-2 overflow-x-auto">
          <table aria-label={copy.whyTitle} className="w-full min-w-[560px] text-start">
            <thead>
              <tr className="text-muted-foreground">{[copy.step, copy.incomplete, copy.switchedOff, copy.draft, copy.pendingReview, copy.needsRevision].map((label) => <th key={label} scope="col" className="p-1.5 text-start">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {steps.map((step) => (
                <tr key={step.code}>
                  <th scope="row" className="p-1.5 text-start font-medium">{nameOf(step)}</th>
                  {[step.incomplete, step.switchedOff, step.draft, step.pendingReview, step.needsRevision].map((value, index) => <td key={index} className="p-1.5 tabular-nums">{value}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="text-muted-foreground">{copy.combinations(combinations)}</p>
      {combinations.noRule > 0 ? <FormAlert tone="warning">{copy.noRuleHint}</FormAlert> : null}
      {truncated ? <FormAlert tone="info">{copy.truncated}</FormAlert> : null}
    </SurfaceCard>
  );
}

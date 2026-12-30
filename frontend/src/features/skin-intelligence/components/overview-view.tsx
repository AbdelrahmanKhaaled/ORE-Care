"use client";

import { CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { StatusBadge } from "@/design-system/components/badges";
import { FormAlert } from "@/features/product-intelligence/components/shared";
import { adminKeys } from "@/lib/query-keys";
import { getIntelligenceOverview, getQuestionnaireAnalytics, getRecommendationAnalytics, getRoutineAnalytics } from "@/services/api/skin-intelligence.api";
import type { DateRange, IntelligenceOverview } from "@/types/skin-intelligence";
import { PAGE_PATHS } from "./section-nav";
import { Loaded, Page, Panel, RangeFilter, Tile, Tiles, useIntelligenceCopy, useRange } from "./shared";

const keys = adminKeys.skinIntelligence;

export function OverviewView() {
  const { copy } = useIntelligenceCopy();
  const canSeeProducts = useCan("products.view");
  const canSeeAnalytics = useCan("analytics.view");
  return (
    <Page title={copy.overview.title} description={copy.overview.description}>
      {canSeeProducts ? <Catalogue /> : <FormAlert tone="info">{copy.overview.noCatalogue}</FormAlert>}
      {canSeeAnalytics ? <Usage /> : <FormAlert tone="info">{copy.overview.noAnalytics}</FormAlert>}
    </Page>
  );
}

function Catalogue() {
  const query = useQuery({ queryKey: keys.overview(), queryFn: getIntelligenceOverview });
  return <Loaded query={query}>{(data) => <><Counts data={data} /><Release data={data} /></>}</Loaded>;
}

function Counts({ data }: { data: IntelligenceOverview }) {
  const { copy, number, when } = useIntelligenceCopy();
  const { cards } = copy.overview;
  const { readiness, approvals } = PAGE_PATHS;
  const { catalogue } = data;
  // A number opens the list it counts, when there is a filter for it.
  const links: Array<[keyof typeof cards, string?, string?]> = [
    ["total", readiness], ["classified"], ["complete", `${readiness}?completeness=COMPLETE`], ["approved", `${readiness}?reviewStatus=APPROVED`], ["pendingReview", `${approvals}?queue=waiting`],
    ["needsRevision", `${approvals}?queue=revision`], ["withdrawn", `${approvals}?queue=outdated`], ["missingIngredients", `${approvals}?queue=ingredients`],
    ["routineEligible", `${readiness}?routineEligibility=ELIGIBLE`], ["recommendationEligible", `${readiness}?recommendationEligibility=ELIGIBLE`, copy.overview.recommendationHint],
    ["missingCompatibility", PAGE_PATHS.library, copy.overview.compatibilityHint],
  ];
  return (
    <Panel title={copy.overview.catalogue} hint={copy.overview.catalogueHint(when(data.countedAt))}>
      <Tiles>
        {links.map(([key, href, hint]) => <Tile key={key} label={cards[key]} value={number(catalogue[key])} hint={hint} href={href} />)}
      </Tiles>
    </Panel>
  );
}

function Release({ data }: { data: IntelligenceOverview }) {
  const { copy, when, number } = useIntelligenceCopy();
  const text = copy.overview;
  const { release, refresh, retention } = data;
  const gate = (met: boolean, label: string, state: string) => {
    const Icon = met ? CircleCheckIcon : CircleDashedIcon;
    return <><Icon className={met ? "size-4 shrink-0 text-emerald-600 dark:text-emerald-400" : "size-4 shrink-0 text-muted-foreground"} aria-hidden="true" /><span className="text-foreground">{label}</span><span className="ms-auto text-muted-foreground">{state}</span></>;
  };
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <Panel title={text.release} hint={text.releaseHint}>
        <ul className="flex flex-col gap-2">
          {([[text.routineSwitch, release.skinRoutine], [text.recommendationSwitch, release.personalizedRecommendations]] as const).map(([label, on]) => (
            <li key={label} className="flex items-center justify-between gap-3"><span className="font-medium text-foreground">{label}</span><StatusBadge variant={on ? "active" : "draft"}>{on ? text.on : text.off}</StatusBadge></li>
          ))}
        </ul>
        <div>
          <h3 className="font-medium text-foreground">{text.alwaysTitle}</h3>
          <ul className="mt-1 list-disc ps-5 text-muted-foreground">{release.alwaysOn.map((code) => <li key={code}>{text.always[code]}</li>)}</ul>
        </div>
        <p className="text-muted-foreground">{text.lastRefresh(refresh.lastRefreshAt ? when(refresh.lastRefreshAt) : text.never)}{refresh.stale ? ` (${text.stale})` : ""}</p>
        <p className="text-muted-foreground">{text.retention(retention.days, retention.deletesExpired)}</p>
      </Panel>
      <Panel title={text.gatesTitle} hint={text.gatesHint}>
        <div>
          <h3 className="font-medium text-foreground">{text.gatesMeasured}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {release.gates.measured.map(({ code, met, value }) => <li key={code} className="flex items-center gap-2">{gate(met, text.measured[code], `${met ? text.met : text.notMet}${value === null ? "" : ` (${number(value)})`}`)}</li>)}
          </ul>
        </div>
        <div>
          <h3 className="font-medium text-foreground">{text.gatesOwner}</h3>
          <ul className="mt-2 flex flex-col gap-2">{release.gates.owner.map(({ code }) => <li key={code} className="flex items-center gap-2">{gate(false, text.owner[code], text.openGate)}</li>)}</ul>
        </div>
      </Panel>
    </div>
  );
}

function Usage() {
  const { copy } = useIntelligenceCopy();
  const { range, setRange } = useRange();
  return (
    <Panel title={copy.overview.usage}>
      <RangeFilter range={range} onChange={setRange} />
      <UsageNumbers range={range} />
    </Panel>
  );
}

function UsageNumbers({ range }: { range: DateRange }) {
  const { copy, number, day } = useIntelligenceCopy();
  const text = copy.overview;
  const options = { placeholderData: keepPreviousData };
  const questionnaire = useQuery({ queryKey: keys.questionnaire(range), queryFn: () => getQuestionnaireAnalytics(range), ...options });
  const routines = useQuery({ queryKey: keys.routines(range), queryFn: () => getRoutineAnalytics(range), ...options });
  const recommendations = useQuery({ queryKey: keys.recommendations(range), queryFn: () => getRecommendationAnalytics(range), ...options });
  /** Zero only when it was possible to count. */
  const known = (value: number, availableFrom: string | null) => ({ value: availableFrom === null ? "—" : number(value), hint: availableFrom === null ? copy.common.nothingYet : copy.common.since(day(availableFrom)) });
  return (
    <div className="flex flex-col gap-3">
      <Loaded query={questionnaire}>{(data) => <Tiles><Tile label={text.questionnaires} {...known(data.submitted.submissions, data.submitted.availableFrom)} href={PAGE_PATHS.questionnaire} /></Tiles>}</Loaded>
      <Loaded query={routines}>{(data) => <Tiles><Tile label={text.routines} {...known(data.saved.made, data.saved.availableFrom)} href={PAGE_PATHS.routineAnalytics} /><Tile label={text.active} value={number(data.current.active)} href={PAGE_PATHS.routineAnalytics} /></Tiles>}</Loaded>
      <Loaded query={recommendations}>
        {(data) => <Tiles>{([[text.sections, "views"], [text.clicks, "clicks"], [text.orders, "orders"]] as const).map(([label, key]) => <Tile key={key} label={label} {...known(data.totals[key], data.availableFrom)} href={PAGE_PATHS.recommendationAnalytics} />)}</Tiles>}
      </Loaded>
    </div>
  );
}

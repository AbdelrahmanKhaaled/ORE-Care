"use client";

import * as React from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCan } from "@/components/shared/can";
import { FilterSelect } from "@/design-system/components/inputs";
import { FormAlert, Pager } from "@/features/product-intelligence/components/shared";
import { RECOMMENDATIONS_COPY } from "@/features/recommendations/copy";
import { QuestionnairePanel } from "@/features/skin-questionnaire/components/questionnaire-panel";
import { adminKeys } from "@/lib/query-keys";
import { getQuestionnaireAnalytics, getRecommendationAnalytics, getRecommendedProducts, getRoutineAnalytics, type RecommendedProductsQuery } from "@/services/api/skin-intelligence.api";
import { SECTIONS, type PreviewExclusion, type Section } from "@/types/recommendations";
import type { DateRange } from "@/types/skin-intelligence";
import { Bars, DataTable, Empty, ExportButton, Loaded, Page, Panel, RangeFilter, SeriesPanel, Tile, Tiles, useIntelligenceCopy, useRange } from "./shared";

const keys = adminKeys.skinIntelligence;

// ---- questionnaire ----

export function QuestionnaireView() {
  const { copy } = useIntelligenceCopy();
  const canSeeAnalytics = useCan("analytics.view");
  const canSeeQuestions = useCan("skin_questionnaire.view");
  return (
    <Page title={copy.questionnaire.title} description={copy.questionnaire.description}>
      {canSeeAnalytics ? <QuestionnaireUse /> : null}
      {canSeeQuestions ? <section aria-label={copy.questionnaire.manage}><QuestionnairePanel /></section> : null}
    </Page>
  );
}

function QuestionnaireUse() {
  const { copy, number, percent } = useIntelligenceCopy();
  const text = copy.questionnaire;
  const { range, setRange } = useRange();
  const query = useQuery({ queryKey: keys.questionnaire(range), queryFn: () => getQuestionnaireAnalytics(range), placeholderData: keepPreviousData });
  return (
    <>
      <RangeFilter range={range} onChange={setRange} />
      <Loaded query={query}>
        {({ submitted, series, unavailable, current, period, smallCohort }) => (
          <>
            <Panel title={text.usage} hint={text.usageHint}>
              {submitted.availableFrom === null ? <Empty /> : (
                <Tiles>{(["submissions", "customers", "firstTime", "updates"] as const).map((key) => <Tile key={key} label={text[key]} value={number(submitted[key])} />)}</Tiles>
              )}
            </Panel>
            <SeriesPanel title={text.chart} field="submissions" points={series} interval={period.interval} availableFrom={submitted.availableFrom} />
            <Panel title={text.current} hint={copy.common.tooFewHint(smallCohort)}>
              <Tiles>
                <Tile label={text.profiles} value={number(current.profiles)} />
                <Tile label={text.complete} value={current.complete === null ? copy.common.tooFew : number(current.complete)} hint={current.completeShare === null ? undefined : percent(current.completeShare)} />
              </Tiles>
              <div className="grid gap-6 lg:grid-cols-3">
                <Group title={text.missing}><Bars label={text.missing} rows={current.missing.map((row) => ({ key: row.question, label: text.questions[row.question], count: row.count }))} /></Group>
                <Group title={text.permission}><Bars label={text.permission} rows={current.permission.map((row) => ({ key: row.status, label: text.permissions[row.status], count: row.count }))} /></Group>
                <Group title={text.versions}><Bars label={text.versions} rows={current.versions.map((row) => ({ key: String(row.version), label: row.version === null ? text.older : text.version(row.version), count: row.count }))} /></Group>
              </div>
            </Panel>
            <Panel title={text.unavailable} hint={text.unavailableHint}>
              <ul className="list-disc ps-5 text-foreground">{unavailable.map(({ metric }) => <li key={metric}>{text.metrics[metric]}</li>)}</ul>
            </Panel>
          </>
        )}
      </Loaded>
    </>
  );
}

const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="flex min-w-0 flex-col gap-3"><h3 className="font-medium text-foreground">{title}</h3>{children}</div>;

// ---- routines ----

export function RoutineAnalyticsView() {
  const { copy, number, percent, day } = useIntelligenceCopy();
  const text = copy.routine;
  const { range, setRange } = useRange();
  const query = useQuery({ queryKey: keys.routines(range), queryFn: () => getRoutineAnalytics(range), placeholderData: keepPreviousData });
  const since = (from: string | null) => (from ? copy.common.since(day(from)) : copy.common.nothingYet);
  /** "—" before anything could be counted. */
  const known = (from: string | null, value: number) => (from === null ? "—" : number(value));
  return (
    <Page title={text.title} description={text.description} actions={<ExportButton report="routines" query={range} />}>
      <RangeFilter range={range} onChange={setRange} />
      <Loaded query={query}>
        {({ requests, saved, series, cart, reminders, current, period }) => (
          <>
            <Tiles>
              <Tile label={text.attempts} value={known(requests.availableFrom, requests.attempts)} hint={since(requests.availableFrom)} />
              <Tile label={text.success} value={percent(requests.successRate)} hint={requests.successRate === null ? copy.common.noRate : `${number(requests.succeeded)} / ${number(requests.attempts)}`} />
              <Tile label={text.saved} value={known(saved.availableFrom, saved.total)} hint={since(saved.availableFrom)} />
              <Tile label={text.customers} value={known(saved.availableFrom, saved.customers)} />
              <Tile label={text.cart} value={known(cart.availableFrom, cart.productsAdded)} hint={since(cart.availableFrom)} />
              <Tile label={text.reminders} value={known(reminders.availableFrom, reminders.sent)} hint={since(reminders.availableFrom)} />
            </Tiles>
            <SeriesPanel title={text.chart} field="made" points={series} interval={period.interval} availableFrom={saved.availableFrom} />
            <div className="grid items-start gap-6 xl:grid-cols-2">
              <Panel title={text.outcomes} hint={text.outcomesHint(requests.repeated)}><Bars label={text.outcomes} rows={requests.outcomes.map((row) => ({ key: row.outcome, label: text.outcome[row.outcome] ?? row.outcome, count: row.count }))} /></Panel>
              <Panel title={text.blocked}><Bars label={text.blocked} rows={requests.blockedBy.map((row) => ({ key: row.reason, label: text.block[row.reason] ?? row.reason, count: row.count }))} /></Panel>
              <Panel title={text.made} hint={text.madeHint}>
                <DataTable label={text.made} minWidth="" empty="" head={[copy.common.what, copy.common.count]} rows={(["made", "regenerated", "replacements", "complete", "partial", "basic", "full"] as const).map((key) => ({ key, cells: [text.rows[key], number(saved[key])] }))} />
                <DataTable label={text.periods} minWidth="" empty="" head={[text.periods, text.saved, text.filled]} rows={saved.periods.map((row) => ({ key: row.period, cells: [row.period === "MORNING" ? text.morning : text.evening, number(row.routines), `${percent(row.filledShare)} (${number(row.filledSteps)} / ${number(row.requiredSteps)})`] }))} />
              </Panel>
              <Panel title={text.now} hint={text.staleHint}>
                <DataTable label={text.now} minWidth="" empty="" head={[copy.common.what, copy.common.count]} rows={(["active", "withReminders", "stale"] as const).map((key) => ({ key, cells: [text[key], number(current[key])] }))} />
                <Bars label={text.stale} rows={current.staleBecause.map((row) => ({ key: row.reason, label: text.staleReasons[row.reason] ?? row.reason, count: row.count }))} />
              </Panel>
              <Panel title={text.reminderTitle}><Bars label={text.reminderTitle} rows={reminders.outcomes.map((row) => ({ key: row.outcome, label: text.reminder[row.outcome] ?? row.outcome, count: row.count }))} /></Panel>
            </div>
          </>
        )}
      </Loaded>
    </Page>
  );
}

// ---- recommendations ----

export function RecommendationAnalyticsView() {
  const { copy, number, percent, money, locale, day } = useIntelligenceCopy();
  const text = copy.recommendation;
  const { sections: sectionNames, exclusion } = RECOMMENDATIONS_COPY[locale];
  const { range, setRange } = useRange();
  const query = useQuery({ queryKey: keys.recommendations(range), queryFn: () => getRecommendationAnalytics(range), placeholderData: keepPreviousData });
  return (
    <Page title={text.title} description={text.description} actions={<ExportButton report="recommendations" query={range} />}>
      <RangeFilter range={range} onChange={setRange} />
      <Loaded query={query}>
        {({ totals, currency, availableFrom, attribution, freshness, series, sections, audiences, answers, coverage, notInterested, period }) => {
          const known = (value: string) => (availableFrom === null ? "—" : value);
          return (
            <>
              {freshness.stale ? <FormAlert tone="warning">{text.stale}</FormAlert> : null}
              <Tiles>
                <Tile label={text.seen} value={known(number(totals.views))} hint={availableFrom ? copy.common.since(day(availableFrom)) : copy.common.nothingYet} />
                <Tile label={text.opened} value={known(number(totals.clicks))} />
                <Tile label={text.openRate} value={percent(totals.viewClickRate)} hint={totals.viewClickRate === null ? copy.common.noRate : `${number(totals.clickedViews)} / ${number(totals.views)}`} />
                <Tile label={text.added} value={known(number(totals.cartAdds))} />
                <Tile label={text.orders} value={known(number(totals.orders))} />
                <Tile label={text.value} value={known(money(totals.revenue, currency))} hint={text.valueHint} />
              </Tiles>
              <p className="text-xs text-muted-foreground">{text.causality(attribution.cartHours, attribution.orderDays)} {text.recalculated(freshness.recalculatedDays)}</p>
              <SeriesPanel title={text.chartViews} field="views" points={series} interval={period.interval} availableFrom={availableFrom} />
              <div className="grid items-start gap-6 xl:grid-cols-2">
                <SeriesPanel title={text.chartClicks} field="clicks" points={series} interval={period.interval} availableFrom={availableFrom} />
                <SeriesPanel title={text.chartOrders} field="orders" points={series} interval={period.interval} availableFrom={availableFrom} />
              </div>
              <Panel title={text.sectionsTitle} hint={text.ordersHint}>
                <DataTable
                  label={text.sectionsTitle}
                  minWidth="min-w-[860px]"
                  empty=""
                  head={[text.section, text.seen, text.opened, text.openRate, text.added, text.orders, text.lines, text.value]}
                  rows={sections.map((row) => ({ key: row.section, cells: [sectionNames[row.section], number(row.views), number(row.clicks), percent(row.viewClickRate), number(row.cartAdds), number(row.orders), number(row.items), money(row.revenue, currency)] }))}
                />
              </Panel>
              <Panel title={text.audiences}>
                <DataTable
                  label={text.audiences}
                  empty=""
                  head={[text.audiences, text.seen, text.opened, text.openRate, text.orders]}
                  rows={audiences.map((row) => ({ key: row.audience, cells: [text.audience[row.audience], number(row.views), number(row.clicks), percent(row.viewClickRate), number(row.orders)] }))}
                />
              </Panel>
              <div className="grid items-start gap-6 xl:grid-cols-2">
                <Panel title={text.answers} hint={answers.availableFrom ? copy.common.since(day(answers.availableFrom)) : undefined}>
                  {answers.availableFrom === null ? <Empty /> : <Bars label={text.answers} rows={(["personal", "general", "omitted"] as const).map((key) => ({ key, label: text[key], count: answers.forYou[key] }))} />}
                </Panel>
                <Panel title={text.exclusions} hint={text.exclusionsHint}>
                  <Bars label={text.exclusions} rows={answers.exclusions.map((row) => ({ key: row.reason, label: exclusion[row.reason as PreviewExclusion] ?? row.reason, count: row.count }))} />
                </Panel>
                <Panel title={text.coverage}>
                  <DataTable label={text.coverage} minWidth="" empty="" head={[copy.common.what, copy.common.count]} rows={[
                    { key: "active", cells: [text.active, number(coverage.activeProducts)] }, { key: "sold", cells: [text.sold, number(coverage.productsWithSales)] },
                    { key: "together", cells: [text.together, `${number(coverage.productsBoughtTogether)} (${percent(coverage.boughtTogetherShare)})`] }, { key: "no", cells: [text.notInterested, number(notInterested)] },
                  ]} />
                </Panel>
              </div>
            </>
          );
        }}
      </Loaded>
      <RecommendedProductsPanel key={`${range.from}|${range.to}`} range={range} />
    </Page>
  );
}

const SORTS = ["clicks", "impressions", "cartAdds", "purchases"] as const;

function RecommendedProductsPanel({ range }: { range: DateRange }) {
  const { copy, number, percent, nameOf, locale } = useIntelligenceCopy();
  const text = copy.recommendation;
  const canOpen = useCan("products.view");
  const [filter, setFilter] = React.useState<{ section?: Section; sort: RecommendedProductsQuery["sort"]; page: number }>({ sort: "clicks", page: 1 });
  const { section, sort, page } = filter;
  const request = { ...range, ...(section && { section }), sort };
  const query = useQuery({ queryKey: keys.products({ ...request, page }), queryFn: () => getRecommendedProducts({ ...request, page, limit: 20 }), placeholderData: keepPreviousData });
  return (
    <Panel title={text.productsTitle} hint={text.productsHint} actions={<ExportButton report="recommended-products" query={request} />}>
      <div className="flex flex-wrap gap-2">
        <FilterSelect wrapperClassName="max-w-full" label={text.section} value={section ?? ""} onChange={(event) => setFilter({ sort, page: 1, section: (event.target.value || undefined) as Section | undefined })}>
          <option value="">{text.allSections}</option>
          {SECTIONS.map((code) => <option key={code} value={code}>{RECOMMENDATIONS_COPY[locale].sections[code]}</option>)}
        </FilterSelect>
        <FilterSelect wrapperClassName="max-w-full" label={text.sort} value={sort} onChange={(event) => setFilter({ section, page: 1, sort: event.target.value as typeof sort })}>
          {SORTS.map((code) => <option key={code} value={code}>{text[code]}</option>)}
        </FilterSelect>
      </div>
      <Loaded query={query}>
        {({ items, pagination }) => (
          <>
            <DataTable
              label={text.productsTitle}
              minWidth="min-w-[720px]"
              empty={copy.common.noneInRange}
              head={[copy.readiness.product, text.impressions, text.clicks, text.clickRate, text.cartAdds, text.purchases]}
              rows={items.map((row) => ({
                key: row.product.id,
                cells: [
                  canOpen ? <Link key="name" href={`/products/${row.product.id}`} className="text-primary underline-offset-2 hover:underline"><bdi>{nameOf(row.product)}</bdi></Link> : <bdi key="name">{nameOf(row.product)}</bdi>,
                  number(row.impressions), number(row.clicks), percent(row.clickRate), number(row.cartAdds), number(row.purchases),
                ],
              }))}
            />
            <Pager page={pagination.page} totalPages={pagination.totalPages} onChange={(next) => setFilter({ ...filter, page: next })} />
          </>
        )}
      </Loaded>
    </Panel>
  );
}

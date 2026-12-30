"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { DownloadIcon } from "lucide-react";
import { useMutation, type UseQueryResult } from "@tanstack/react-query";
import { PageHeader } from "@/components/shared/page-header";
import { SkeletonChart } from "@/components/ui/loading";
import { BrandButton } from "@/design-system/components/buttons";
import { SurfaceCard } from "@/design-system/components/cards";
import { todayUtc } from "@/features/analytics/utils/analytics-range";
import { FormAlert, LoadError } from "@/features/product-intelligence/components/shared";
import { LanguageToggle, LocalizedArea, useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { errorText } from "@/features/product-intelligence/utils/state";
import { notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { getReport, type ReportName } from "@/services/api/skin-intelligence.api";
import type { DateRange, SeriesPoint } from "@/types/skin-intelligence";
import { INTELLIGENCE_COPY } from "../copy";
import { isValidRange, lastDays, RANGE_DAYS } from "../range";

const SeriesChart = dynamic(() => import("./series-chart"), { ssr: false, loading: () => <SkeletonChart className="h-full" /> });

export function useIntelligenceCopy() {
  const language = useIntelligenceLanguage();
  const { locale } = language;
  return React.useMemo(() => {
    const tag = locale === "ar" ? "ar-SA-u-ca-gregory" : "en-GB";
    return {
      ...language,
      copy: INTELLIGENCE_COPY[locale],
      number: (value: number) => value.toLocaleString(tag),
      percent: (value: number | null) => (value === null ? "—" : value.toLocaleString(tag, { style: "percent", maximumFractionDigits: 1 })),
      money: (value: number, currency: string) => `${value.toLocaleString(tag, { maximumFractionDigits: 2 })} ${currency}`,
      /** A UTC day, whatever the time zone of the browser. */
      day: (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
    };
  }, [language, locale]);
}

export function Page({ title, description, actions, children }: { title: string; description: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <LocalizedArea className="flex flex-col gap-6">
      <PageHeader title={title} description={description} actions={<>{actions}<LanguageToggle /></>} />
      {children}
    </LocalizedArea>
  );
}

/** Loading, failed, or the data. Earlier data stays visible when an update fails, and the failure is named. */
export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => React.ReactNode }) {
  const { t, locale } = useIntelligenceLanguage();
  if (query.data === undefined) {
    return query.error ? <LoadError error={query.error} onRetry={() => query.refetch()} /> : <p role="status" className="p-6 text-xs text-muted-foreground">{t.common.loading}</p>;
  }
  return (
    <div aria-busy={query.isPlaceholderData} className={cn("flex flex-col gap-6 transition-opacity", query.isPlaceholderData && "opacity-60")}>
      {query.error ? <FormAlert tone="warning">{errorText(query.error, t, locale)}</FormAlert> : null}
      {children(query.data)}
    </div>
  );
}

export function Panel({ title, hint, actions, children, className }: { title: string; hint?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  const id = React.useId();
  return (
    <SurfaceCard className={className}>
      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={id} className="text-sm font-semibold text-foreground">{title}</h2>
            {hint ? <p className="mt-0.5 text-muted-foreground">{hint}</p> : null}
          </div>
          {actions}
        </div>
        {children}
      </section>
    </SurfaceCard>
  );
}

/** One number. With `href` it opens the list behind it. */
export function Tile({ label, value, hint, href }: { label: string; value: string; hint?: string; href?: string }) {
  const body = (
    <>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold text-foreground">{value}</span>
      {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
    </>
  );
  const look = "flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-4";
  if (!href) return <div className={look}>{body}</div>;
  return <Link href={href} className={cn(look, "hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{body}</Link>;
}
export const Tiles = ({ children }: { children: React.ReactNode }) => <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{children}</div>;

const cell = "p-2 text-start align-top";
export function DataTable({ label, head, rows, empty, minWidth = "min-w-[560px]" }: { label: string; head: string[]; rows: Array<{ key: string; cells: React.ReactNode[] }>; empty: string; minWidth?: string }) {
  if (rows.length === 0) return <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className={cn("w-full text-start text-xs", minWidth)}>
        <thead>
          <tr className="border-b border-border text-muted-foreground">{head.map((text) => <th key={text} scope="col" className={cn(cell, "font-medium")}>{text}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rows.map(({ key, cells: [first, ...others] }) => (
            <tr key={key}>
              <th scope="row" className={cn(cell, "font-medium text-foreground")}>{first}</th>
              {others.map((content, index) => <td key={index} className={cn(cell, "tabular-nums")}>{content}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Parts of a whole or kinds of reasons, longest first. The number is always written next to the bar. */
export function Bars({ label, rows, empty }: { label: string; rows: Array<{ key: string; label: string; count: number | null }>; empty?: string }) {
  const { copy, number } = useIntelligenceCopy();
  const most = Math.max(1, ...rows.map((row) => row.count ?? 0));
  if (rows.length === 0) return <p className="text-muted-foreground">{empty ?? copy.common.noneInRange}</p>;
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-1">
          <span className="flex justify-between gap-3">
            <span className="text-foreground">{row.label}</span>
            <span className={row.count === null ? "text-muted-foreground" : "font-semibold tabular-nums text-foreground"}>{row.count === null ? copy.common.tooFew : number(row.count)}</span>
          </span>
          <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
            {row.count ? <span className="block h-full rounded-full bg-chart-1" style={{ width: `${Math.max(1, (row.count / most) * 100)}%` }} /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One measure over time, and the same numbers as a table. Days before recording started stay empty. */
export function SeriesPanel<K extends string>({ title, field, points, interval, availableFrom }: { title: string; field: K; points: Array<SeriesPoint<K>>; interval: "day" | "week"; availableFrom: string | null }) {
  const { copy, day, number, locale } = useIntelligenceCopy();
  const data = points.map((point) => ({ start: point.start, value: point[field] as number | null }));
  const labelOf = (start: string) => (interval === "week" ? copy.common.week(day(start)) : day(start));
  const partly = data.some((point) => point.value === null);
  return (
    <Panel title={title} hint={availableFrom ? copy.common.since(day(availableFrom)) : undefined}>
      {availableFrom === null ? (
        <Empty />
      ) : !data.some((point) => point.value) ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted-foreground">{copy.common.noneInRange}</p>
      ) : (
        <>
          <div className="h-56 w-full" dir="ltr">
            <SeriesChart data={data} name={title} reversed={locale === "ar"} labelOf={labelOf} format={number} />
          </div>
          {partly ? <p className="text-muted-foreground">{copy.common.missingDays}</p> : null}
          <details>
            <summary className="cursor-pointer text-muted-foreground">{copy.common.showTable}</summary>
            <div className="mt-2 max-h-72 overflow-y-auto">
              <DataTable label={title} minWidth="" empty="" head={[copy.common.date, copy.common.count]} rows={data.map((point) => ({ key: point.start, cells: [labelOf(point.start), point.value === null ? copy.common.notKnown : number(point.value)] }))} />
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}

export function Empty() {
  const { copy } = useIntelligenceCopy();
  return (
    <div className="rounded-xl border border-dashed border-border p-6 text-center">
      <p className="font-medium text-foreground">{copy.common.nothingYet}</p>
      <p className="text-muted-foreground">{copy.common.nothingYetHint}</p>
    </div>
  );
}

/** The valid period is returned; an unfinished custom one is kept in the fields only. */
export function useRange() {
  const [range, setRange] = React.useState<DateRange>(() => lastDays(30));
  return { range, setRange };
}

const chip = "whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const dateInput = "h-9 rounded-lg border border-border bg-card px-3 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30 aria-invalid:border-destructive";
export function RangeFilter({ range, onChange }: { range: DateRange; onChange: (range: DateRange) => void }) {
  const { copy } = useIntelligenceCopy();
  const errorId = React.useId();
  const [today] = React.useState(() => todayUtc());
  /** Null while one of the fixed periods is chosen. */
  const [custom, setCustom] = React.useState<DateRange | null>(null);
  const invalid = custom !== null && !isValidRange(custom, today);
  const edit = (change: Partial<DateRange>) => {
    const next = { ...custom!, ...change };
    setCustom(next);
    if (isValidRange(next, today)) onChange(next);
  };
  const look = (active: boolean) => cn(chip, active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground");
  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={copy.range.label} className="flex flex-wrap gap-1.5">
        {RANGE_DAYS.map((days) => {
          const preset = lastDays(days, today);
          const active = custom === null && preset.from === range.from && preset.to === range.to;
          return <button key={days} type="button" aria-pressed={active} className={look(active)} onClick={() => { setCustom(null); onChange(preset); }}>{days === 365 ? copy.range.year : copy.range.days(days)}</button>;
        })}
        <button type="button" aria-pressed={custom !== null} className={look(custom !== null)} onClick={() => setCustom((current) => current ?? range)}>{copy.range.custom}</button>
      </div>
      {custom ? (
        <div className="flex flex-wrap items-end gap-3 text-xs">
          {(["from", "to"] as const).map((key) => (
            <label key={key} className="flex flex-col gap-1 text-muted-foreground">
              {copy.range[key]}
              <input type="date" value={custom[key]} max={today} aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined} className={dateInput} onChange={(event) => edit({ [key]: event.target.value })} />
            </label>
          ))}
          <p className="pb-2 text-muted-foreground">{copy.range.hint}</p>
        </div>
      ) : null}
      {invalid ? <p id={errorId} role="alert" className="text-xs text-destructive">{copy.range.invalid}</p> : null}
    </div>
  );
}

export function ExportButton({ report, query }: { report: ReportName; query: object }) {
  const { copy, t, locale } = useIntelligenceCopy();
  const run = useMutation({
    mutationFn: async () => {
      const text = await getReport(report, query);
      // Browsers drop the mark when they read the answer; without it Excel cannot read Arabic.
      const url = URL.createObjectURL(new Blob(["\uFEFF", text.replace(/^\uFEFF/, "")], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${report}-${todayUtc()}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onSuccess: () => notifySuccess(copy.common.exported),
  });
  return (
    <div className="flex max-w-xs flex-col items-end gap-2">
      <BrandButton variant="outline" size="sm" isLoading={run.isPending} onClick={() => run.mutate()} leftIcon={<DownloadIcon className="size-3.5" aria-hidden="true" />}>{run.isPending ? copy.common.exporting : copy.common.export}</BrandButton>
      {run.error ? <FormAlert>{errorText(run.error, t, locale)}</FormAlert> : null}
    </div>
  );
}

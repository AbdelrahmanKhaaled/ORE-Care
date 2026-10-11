"use client";

import { ArrowRight, RefreshCw, ShoppingBag, Sparkles, WandSparkles } from "lucide-react";
import type { ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { ProductGrid, ProductGridSkeleton } from "@/features/catalog/components/product-grid";
import { useRecommendations } from "@/features/skin-analysis/hooks/use-skin-analysis";
import { METRIC_ICONS } from "@/features/skin-analysis/components/metric-icons";
import {
  FOCUS_SCORE_THRESHOLD,
  RECOMMENDATION_LIMIT,
  confidencePercent,
  metricLabel,
  toProductListItem,
} from "@/features/skin-analysis/lib/skin-analysis";
import { CONCERN_ICONS, SKIN_TYPE_ICONS } from "@/features/skin-profile/components/skin-icons";
import { formatOrderDateTime } from "@/features/orders/lib/orders";
import { cn } from "@/lib/utils";
import type { SkinAnalysis, SkinAnalysisResult } from "@/types/skin-analysis";

export const REPORT_HEADING_ID = "skin-report-title";

interface AnalysisReportProps {
  analysis: SkinAnalysis & { result: SkinAnalysisResult };
  /** Recommendations follow the latest completed analysis only. */
  isLatest: boolean;
  /** The skin profile was edited after this analysis ran. */
  profileChanged: boolean;
  /** Null when there's no skin profile to analyse. */
  onRunAgain: (() => void) | null;
  problem?: ReactNode;
}

function Panel({ title, id, description, children, className }: { title: string; id: string; description?: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("flex flex-col gap-5 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6", className)}>
      <div className="flex flex-col gap-1">
        <h3 id={id} className="text-lg font-bold tracking-tight text-ink">
          {title}
        </h3>
        {description ? <p className="text-sm text-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A completed analysis: the app's "AI skin report" card, its key facts, scores and matching products. */
export function AnalysisReport({ analysis, isLatest, profileChanged, onRunAgain, problem }: AnalysisReportProps) {
  const { result } = analysis;
  const SkinIcon = SKIN_TYPE_ICONS[result.skinType.code] ?? Sparkles;
  const analysedAt = formatOrderDateTime(analysis.completedAt ?? analysis.createdAt);
  const focusAreas = result.metrics.filter((entry) => entry.score < FOCUS_SCORE_THRESHOLD);

  const facts = [
    { label: "Skin type", value: result.skinType.name },
    {
      label: result.concerns.length === 1 ? "Concern" : "Concerns",
      value: result.concerns.length > 0 ? result.concerns.map((concern) => concern.name).join(", ") : "None detected",
    },
    ...(result.headlineGoal ? [{ label: "Goal", value: result.headlineGoal }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-labelledby={REPORT_HEADING_ID}
        className="relative isolate flex flex-col gap-6 overflow-hidden rounded-hero bg-brand-gradient-deep p-6 text-white shadow-glow sm:p-10"
      >
        <span aria-hidden="true" className="absolute -top-20 -right-16 -z-10 size-72 rounded-full bg-white/10 blur-2xl" />
        <span aria-hidden="true" className="absolute -bottom-24 left-1/3 -z-10 size-64 rounded-full bg-violet-accent/40 blur-3xl" />
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="flex min-w-0 items-start gap-4 sm:gap-5">
            <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/40 backdrop-blur-md sm:size-16">
              <SkinIcon className="size-7" />
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <p className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-white/80 uppercase">
                <WandSparkles aria-hidden="true" className="size-3.5" />
                AI skin report
              </p>
              <h2 id={REPORT_HEADING_ID} tabIndex={-1} className="font-display text-3xl leading-tight font-semibold break-words outline-none sm:text-4xl">
                {result.summary ?? `Your skin appears ${result.skinType.name.toLowerCase()}.`}
              </h2>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/75 sm:text-sm">
                <span>Analysed {analysedAt}</span>
                <span>{confidencePercent(result.confidenceScore)}% confidence</span>
              </p>
            </div>
          </div>
          {onRunAgain ? (
            <Button variant="light" onClick={onRunAgain} className="shrink-0 self-start">
              <RefreshCw aria-hidden="true" />
              Run a new analysis
            </Button>
          ) : null}
        </div>

        <dl className="grid gap-3 sm:grid-cols-3">
          {facts.map(({ label, value }) => (
            <div key={label} className="flex flex-col-reverse gap-1 rounded-card border border-white/25 bg-white/15 px-4 py-3 text-center backdrop-blur-md">
              <dt className="text-[0.6875rem] font-semibold tracking-[0.12em] text-white/75 uppercase">{label}</dt>
              <dd className="font-bold break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {problem}
      {profileChanged ? (
        <Alert title="Your skin profile has changed since this analysis">
          {onRunAgain ? "Run a new analysis to include your latest answers." : "Build your skin profile again to run a new analysis."}
        </Alert>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel
          title="Skin scores"
          id="skin-scores-title"
          description={
            focusAreas.length > 0
              ? `Focus areas: ${focusAreas.map((entry) => metricLabel(entry.metric).toLowerCase()).join(", ")}.`
              : "Each score is out of 100."
          }
        >
          <ul className="flex flex-col gap-4">
            {result.metrics.map(({ metric, score }) => {
              const Icon = METRIC_ICONS[metric];
              const focus = score < FOCUS_SCORE_THRESHOLD;
              return (
                <li key={metric} className="flex items-center gap-3.5">
                  <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
                    <Icon className="size-4.5" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 font-semibold text-ink">
                        {metricLabel(metric)}
                        {focus ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[0.6875rem] font-bold text-warning">Focus area</span> : null}
                      </span>
                      <span className="font-bold text-ink tabular-nums">
                        {score}
                        <span className="font-medium text-muted">/100</span>
                      </span>
                    </div>
                    <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-lavender">
                      <div className={cn("h-full rounded-full", focus ? "bg-warning" : "bg-brand-gradient")} style={{ width: `${score}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel title="Detected concerns" id="skin-detected-title">
          {result.concerns.length > 0 ? (
            <ul aria-label="Detected concerns" className="flex flex-col gap-3">
              {result.concerns.map((concern) => {
                const Icon = CONCERN_ICONS[concern.code] ?? Sparkles;
                return (
                  <li key={concern.id} className="flex items-center gap-3">
                    <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
                      <Icon className="size-4.5" />
                    </span>
                    <span className="text-sm font-semibold break-words text-ink">{concern.name}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">No concerns were detected in this analysis.</p>
          )}
        </Panel>
      </div>

      {isLatest ? <Recommendations /> : null}
    </div>
  );
}

function Recommendations() {
  const recommendations = useRecommendations(true);
  const items = recommendations.data?.items ?? [];
  const byId = new Map(items.map((item) => [item.product.id, item]));

  let body;
  if (recommendations.isError && !recommendations.data) {
    body = (
      <ErrorState
        title="Your recommendations didn't load"
        description="We couldn't load your matching products. Please try again."
        onRetry={() => void recommendations.refetch()}
        retrying={recommendations.isFetching}
      />
    );
  } else if (!recommendations.data) {
    body = <ProductGridSkeleton count={4} label="Loading your recommendations" />;
  } else if (items.length === 0) {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-panel border border-dashed border-line-strong p-6">
        <p className="text-sm text-muted">No products match your skin right now. New arrivals are added regularly.</p>
        <ButtonLink href="/categories" variant="secondary">
          Browse all products
          <ArrowRight aria-hidden="true" />
        </ButtonLink>
      </div>
    );
  } else {
    body = (
      <ProductGrid
        aria-label="Recommended products"
        products={items.map((item) => toProductListItem(item.product))}
        renderFooter={(product) => {
          const item = byId.get(product.id);
          if (!item) return null;
          return (
            <div className="flex flex-col gap-1.5">
              <span className="w-fit rounded-full bg-lavender px-2.5 py-1 text-[0.6875rem] font-bold text-brand-700">{item.score}% match</span>
              {item.reasons[0] ? <p className="line-clamp-2 text-xs text-brand-700">{item.reasons[0]}</p> : null}
            </div>
          );
        }}
      />
    );
  }

  return (
    <section aria-labelledby="skin-recommendations-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <p className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-brand-600 uppercase">
          <ShoppingBag aria-hidden="true" className="size-3.5" />
          Matched for you
        </p>
        <h3 id="skin-recommendations-title" className="text-2xl font-bold tracking-tight text-ink">
          Recommended products
        </h3>
        <p className="text-sm text-muted">
          Ranked from your skin profile{recommendations.data?.basedOn.skinAnalysis ? " and this analysis" : ""}. Showing up to {RECOMMENDATION_LIMIT}.
        </p>
      </div>
      {body}
    </section>
  );
}

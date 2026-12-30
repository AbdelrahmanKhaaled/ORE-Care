"use client";

import { ArrowRight, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { ProductGrid, ProductGridSkeleton } from "@/features/catalog/components/product-grid";
import { useRecommendations } from "@/features/skin-analysis/hooks/use-skin-analysis";
import { toProductListItem } from "@/features/skin-analysis/lib/skin-analysis";
import { CareNotices, Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { useSkinLanguage } from "@/features/skin-profile/language";
import type { SkinAnalysis, SkinAnalysisResult } from "@/types/skin-analysis";
import type { AnswerKey, AnswerStatus, Questionnaire } from "@/types/skin-profile";

export const REPORT_HEADING_ID = "skin-report-title";

interface AnalysisReportProps {
  analysis: SkinAnalysis & { result: SkinAnalysisResult };
  /** Used for the wording of fixed choices. */
  questionnaire: Questionnaire | undefined;
  profileChanged: boolean;
  /** Suggestions follow the current answers, so they are only shown with the latest analysis. */
  showRecommendations: boolean;
  /** Null when there are no answers to summarise. */
  onRunAgain: (() => void) | null;
  running: boolean;
}

/** The customer's own answers, with what is unknown shown as unknown. No scores, conditions or predictions. */
export function AnalysisReport({ analysis, questionnaire, profileChanged, showRecommendations, onRunAgain, running }: AnalysisReportProps) {
  const { t, text, date } = useSkinLanguage();
  const { assessment } = analysis.result;
  const { preferences } = assessment;

  const labelOf = (key: AnswerKey, code: string) => {
    const option = questionnaire?.screens.flatMap((screen) => screen.questions).find((question) => question.key === key)?.options.find((item) => item.code === code);
    return option ? text(option, "label") : t.retiredAnswer;
  };
  const answer = (status: AnswerStatus, values: string[]) => (values.length > 0 ? <Values values={values} /> : <span className="text-muted">{t.analysis.statuses[status] || t.notAnswered}</span>);
  const preference = (key: "currentRoutine" | "routineComplexity" | "textures" | "fragrance" | "productPreference") => {
    const value = preferences[key];
    return value === null ? answer("NOT_ANSWERED", []) : <Values values={[value].flat().map((code) => labelOf(key, code))} />;
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-hero bg-brand-gradient-deep p-6 text-white shadow-glow sm:p-8">
        <div className="flex flex-col gap-2">
          <h2 id={REPORT_HEADING_ID} tabIndex={-1} className="font-display text-3xl font-semibold outline-none sm:text-4xl">
            {t.analysis.basedOn}
          </h2>
          <p className="text-sm text-white/85">{t.analysis.created(date(analysis.completedAt ?? analysis.createdAt))}</p>
        </div>
        {onRunAgain && profileChanged ? (
          <Button variant="light" loading={running} onClick={onRunAgain}>
            <RefreshCw aria-hidden="true" />
            {t.analysis.again}
          </Button>
        ) : null}
      </div>

      {profileChanged ? <Alert>{t.analysis.changed}</Alert> : null}
      {assessment.completion.status === "INCOMPLETE" ? <Alert>{t.analysis.incomplete}</Alert> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Facts
          id="skin-analysis-skin"
          title={t.analysis.title}
          facts={[
            [t.analysis.skinType, answer(assessment.skinType.status, assessment.skinType.value ? [text(assessment.skinType.value, "name")] : [])],
            [t.analysis.sensitivity, answer(assessment.sensitivity.status, assessment.sensitivity.value ? [labelOf("sensitivity", assessment.sensitivity.value)] : [])],
            [t.analysis.concerns, answer(assessment.concerns.status, assessment.concerns.values.map((item) => text(item, "name")))],
            [t.analysis.goals, answer(assessment.goals.status, assessment.goals.values.map((item) => text(item, "name")))],
            [
              t.analysis.allergies,
              answer(assessment.allergies.status, [
                ...assessment.allergies.ingredients.map((item) => text(item, "name")),
                ...(assessment.allergies.hasUnlisted ? [t.analysis.unlisted] : []),
              ]),
            ],
          ]}
        />
        <Facts
          id="skin-analysis-preferences"
          title={t.analysis.preferences}
          facts={[
            [t.analysis.routine, preference("currentRoutine")],
            [t.analysis.complexity, preference("routineComplexity")],
            [t.analysis.textures, preference("textures")],
            [t.analysis.fragrance, preference("fragrance")],
            [t.analysis.productPreference, preference("productPreference")],
          ]}
        />
      </div>

      <CareNotices notices={assessment.notices} />
      {showRecommendations ? <Recommendations /> : null}
    </div>
  );
}

function Values({ values }: { values: string[] }) {
  return (
    <span className="flex flex-wrap gap-2">
      {values.map((value, index) => (
        <span key={`${value}-${index}`} className="rounded-full bg-lavender px-3 py-1 font-semibold break-words text-brand-700">
          {value}
        </span>
      ))}
    </span>
  );
}

function Facts({ id, title, facts }: { id: string; title: string; facts: [string, ReactNode][] }) {
  return (
    <Panel id={id} title={title}>
      <dl className="flex flex-col gap-4 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-1.5">
            <dt className="text-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function Recommendations() {
  const { t, locale } = useSkinLanguage();
  const recommendations = useRecommendations(true);
  const items = recommendations.data?.items ?? [];
  const byId = new Map(items.map((item) => [item.product.id, item]));

  let body;
  if (recommendations.isError && !recommendations.data) {
    body = <ErrorState title={t.analysis.recommendationsFailed} description={t.retry} onRetry={() => void recommendations.refetch()} retrying={recommendations.isFetching} />;
  } else if (!recommendations.data) {
    body = <ProductGridSkeleton count={4} label={t.analysis.recommendationsLoading} />;
  } else if (items.length === 0) {
    body = (
      <div className="flex flex-col items-start gap-3 rounded-panel border border-dashed border-line-strong p-6">
        <p className="text-sm text-muted">{recommendations.data.basedOn.skinProfile ? t.analysis.recommendationsNone : t.analysis.recommendationsOff}</p>
        <ButtonLink href="/categories" variant="secondary">
          {t.analysis.browse}
          <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
        </ButtonLink>
      </div>
    );
  } else {
    body = (
      <ProductGrid
        aria-label={t.analysis.recommendations}
        products={items.map((item) => toProductListItem(item.product))}
        renderFooter={(product) => {
          // The API gives reasons in English only.
          const reason = locale === "en" ? byId.get(product.id)?.reasons[0] : undefined;
          return reason ? <p className="line-clamp-2 text-xs text-brand-700">{reason}</p> : null;
        }}
      />
    );
  }

  return (
    <section aria-labelledby="skin-recommendations-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 id="skin-recommendations-title" className="text-2xl font-bold tracking-tight text-ink">
          {t.analysis.recommendations}
        </h3>
        <p className="text-sm text-muted">{t.analysis.recommendationsText}</p>
      </div>
      {body}
    </section>
  );
}

"use client";

import { ArrowRight, ChevronRight, CircleAlert, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { AnalysisReport, REPORT_HEADING_ID } from "@/features/skin-analysis/components/analysis-report";
import { useSkinAnalyses, useSkinAnalysis, useStartSkinAnalysis } from "@/features/skin-analysis/hooks/use-skin-analysis";
import { SKIN_ANALYSIS_PATH, profileChangedSince, skinAnalysisHref, startProblem } from "@/features/skin-analysis/lib/skin-analysis";
import { Panel } from "@/features/skin-profile/components/skin-profile-summary";
import { SkinHeader, SkinHero, SkinSkeleton } from "@/features/skin-profile/components/skin-profile-view";
import { useQuestionnaire, useSkinProfile } from "@/features/skin-profile/hooks/use-skin-profile";
import { SkinArea, useSkinLanguage } from "@/features/skin-profile/language";
import { SKIN_PROFILE_PATH } from "@/features/skin-profile/lib/skin-profile";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import type { SkinAnalysis, SkinAnalysisResult, SkinAnalysisSummary } from "@/types/skin-analysis";

function hasResult(analysis: SkinAnalysis): analysis is SkinAnalysis & { result: SkinAnalysisResult } {
  return analysis.status === "COMPLETED" && analysis.result !== null;
}

/** `/account/skin-analysis`: a summary of the customer's answers. `?id=` opens an earlier one. */
export function SkinAnalysisView() {
  const { t } = useSkinLanguage();
  const router = useRouter();
  const requestedId = useSearchParams().get("id");
  const profile = useSkinProfile();
  const questionnaire = useQuestionnaire();
  const history = useSkinAnalyses();
  const start = useStartSkinAnalysis();

  const items = history.data?.items ?? [];
  const selectedId = requestedId ?? items[0]?.id ?? null;
  const analysis = useSkinAnalysis(selectedId);
  const canStart = profile.data?.exists === true;

  const run = () => {
    if (start.isPending) return;
    start.mutate(undefined, {
      onSuccess: (created) => {
        router.replace(skinAnalysisHref(created.id), { scroll: false });
        requestAnimationFrame(() => document.getElementById(REPORT_HEADING_ID)?.focus());
      },
      onError: (error) => {
        if (startProblem(error) === "profile") void profile.refetch();
      },
    });
  };

  const openProfile = (
    <ButtonLink href={SKIN_PROFILE_PATH} variant="light" size="lg">
      {t.analysis.openProfile}
      <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
    </ButtonLink>
  );

  let body;
  if ((profile.isError && !profile.data) || (history.isError && !history.data)) {
    body = (
      <ErrorState
        title={t.analysis.loadFailed}
        description={t.retry}
        onRetry={() => {
          if (profile.isError) void profile.refetch();
          if (history.isError) void history.refetch();
        }}
        retrying={profile.isFetching || history.isFetching}
      />
    );
  } else if (!profile.data || !history.data) {
    body = <SkinSkeleton label={t.analysis.loading} />;
  } else if (!selectedId) {
    body = canStart ? (
      <SkinHero id="skin-analysis-intro-title" title={t.analysis.introTitle} text={t.analysis.introText}>
        <Button variant="light" size="lg" loading={start.isPending} onClick={run}>
          {t.analysis.start}
        </Button>
      </SkinHero>
    ) : (
      <SkinHero id="skin-analysis-intro-title" title={t.analysis.needsProfileTitle} text={t.analysis.needsProfileText}>
        {openProfile}
      </SkinHero>
    );
  } else if (analysis.isError && !analysis.data) {
    // A malformed id (422) is as unknown as a missing or foreign analysis (404).
    body =
      isApiError(analysis.error) && (analysis.error.status === 404 || analysis.error.status === 422) ? (
        <EmptyState icon={SearchX} title={t.analysis.notFoundTitle} description={t.analysis.notFoundText} action={<ButtonLink href={SKIN_ANALYSIS_PATH}>{t.analysis.openLatest}</ButtonLink>} />
      ) : (
        <ErrorState title={t.analysis.loadFailed} description={t.retry} onRetry={() => void analysis.refetch()} retrying={analysis.isFetching} />
      );
  } else if (!analysis.data) {
    body = <SkinSkeleton label={t.analysis.loading} />;
  } else {
    const current = analysis.data;
    const latestId = start.data?.id ?? items.find((item) => item.status === "COMPLETED")?.id;
    body = (
      <>
        {hasResult(current) ? (
          <AnalysisReport
            analysis={current}
            questionnaire={questionnaire.data}
            profileChanged={profileChangedSince(profile.data, current)}
            showRecommendations={canStart && current.id === latestId}
            onRunAgain={canStart ? run : null}
            running={start.isPending}
          />
        ) : (
          <EmptyState
            icon={CircleAlert}
            title={t.analysis.unfinishedTitle}
            description={t.analysis.unfinishedText}
            action={
              canStart ? (
                <Button loading={start.isPending} onClick={run}>
                  {t.analysis.start}
                </Button>
              ) : (
                <ButtonLink href={SKIN_PROFILE_PATH}>{t.analysis.openProfile}</ButtonLink>
              )
            }
          />
        )}
        {items.length > 1 ? <History items={items} currentId={current.id} /> : null}
      </>
    );
  }

  return (
    <SkinArea>
      <SkinHeader title={t.analysis.title} subtitle={t.analysis.subtitle} />
      <p role="status" className="sr-only">
        {start.isSuccess ? t.analysis.ready : ""}
      </p>
      {start.isError ? <Alert tone="danger">{t.analysis.problems[startProblem(start.error)]}</Alert> : null}
      {body}
    </SkinArea>
  );
}

function History({ items, currentId }: { items: SkinAnalysisSummary[]; currentId: string }) {
  const { t, date } = useSkinLanguage();
  return (
    <Panel id="skin-history-title" title={t.analysis.history}>
      <ul className="flex flex-col divide-y divide-line">
        {items.map((item, index) => (
          <li key={item.id}>
            <Link
              href={skinAnalysisHref(item.id)}
              scroll={false}
              aria-current={item.id === currentId ? "page" : undefined}
              className={cn(
                "-mx-2 flex min-h-14 items-center justify-between gap-3 rounded-card px-2 py-3 text-sm hover:bg-lavender/60 focus-visible:outline-2 focus-visible:outline-brand-500",
                item.id === currentId && "bg-lavender",
              )}
            >
              <span className="flex flex-col">
                <span className="font-semibold text-ink">
                  {date(item.createdAt)}
                  {index === 0 ? <span className="ms-2 text-xs font-bold text-brand-600">{t.analysis.latest}</span> : null}
                </span>
                <span className="text-xs text-muted">{item.status === "COMPLETED" ? t.analysis.completed : t.analysis.noResult}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

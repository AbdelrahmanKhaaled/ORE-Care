"use client";

import { ArrowRight, ChevronLeft, CircleAlert, Clock, RefreshCw, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_PATH } from "@/features/account/lib/profile";
import { AnalysisHistory } from "@/features/skin-analysis/components/analysis-history";
import { AnalysisIntro, INTRO_HEADING_ID } from "@/features/skin-analysis/components/analysis-intro";
import { AnalysisReport, REPORT_HEADING_ID } from "@/features/skin-analysis/components/analysis-report";
import { AnalyzingPanel } from "@/features/skin-analysis/components/analyzing-panel";
import { useSkinAnalyses, useSkinAnalysis, useStartSkinAnalysis } from "@/features/skin-analysis/hooks/use-skin-analysis";
import {
  MIN_ANALYZING_MS,
  SKIN_ANALYSIS_PATH,
  analysisReadiness,
  profileChangedSince,
  skinAnalysisHref,
  startAnalysisProblem,
} from "@/features/skin-analysis/lib/skin-analysis";
import { useSkinProfile } from "@/features/skin-profile/hooks/use-skin-profile";
import { SKIN_PROFILE_PATH, toSkinProfileSnapshot } from "@/features/skin-profile/lib/skin-profile";
import { isApiError } from "@/types/api-error";
import type { SkinAnalysis, SkinAnalysisResult } from "@/types/skin-analysis";

const FAILED_HEADING_ID = "skin-analysis-failed-title";

function focusById(...ids: string[]) {
  requestAnimationFrame(() => {
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) {
        element.focus();
        return;
      }
    }
  });
}

function hasResult(analysis: SkinAnalysis): analysis is SkinAnalysis & { result: SkinAnalysisResult } {
  return analysis.status === "COMPLETED" && analysis.result !== null;
}

/**
 * `/account/skin-analysis`: the AI analysis of the saved skin profile. Before the first analysis it
 * checks the profile is ready, then shows the analyzing screen and the report (`?id=` picks a past one).
 */
export function SkinAnalysisView({ minAnalyzingMs = MIN_ANALYZING_MS }: { minAnalyzingMs?: number }) {
  const router = useRouter();
  const requestedId = useSearchParams().get("id");
  const profile = useSkinProfile();
  const history = useSkinAnalyses();
  const start = useStartSkinAnalysis(minAnalyzingMs);
  const [problem, setProblem] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const items = history.data?.items ?? [];
  const selectedId = requestedId ?? items[0]?.id ?? null;
  const analysis = useSkinAnalysis(selectedId);
  const snapshot = toSkinProfileSnapshot(profile.data);
  const readiness = analysisReadiness(snapshot);

  const startAnalysis = () => {
    if (start.isPending) return;
    setProblem(null);
    setAnnouncement("Analyzing your skin profile.");
    start.mutate(undefined, {
      onSuccess: (created) => {
        router.replace(skinAnalysisHref(created.id), { scroll: false });
        const completed = hasResult(created);
        setAnnouncement(completed ? "Your skin analysis is ready." : "Your skin analysis couldn't be completed.");
        focusById(completed ? REPORT_HEADING_ID : FAILED_HEADING_ID);
      },
      onError: (error) => {
        const { message, reloadProfile } = startAnalysisProblem(error);
        setProblem(message);
        setAnnouncement(message);
        if (reloadProfile) void profile.refetch();
        focusById(REPORT_HEADING_ID, INTRO_HEADING_ID);
      },
    });
  };

  const onStart = readiness.status === "ready" ? startAnalysis : null;
  const problemAlert = problem ? (
    <Alert tone="danger" title="The analysis didn't start">
      {problem}
    </Alert>
  ) : null;

  let body;
  if (start.isPending) {
    body = <AnalyzingPanel durationMs={minAnalyzingMs} />;
  } else if ((profile.isError && !profile.data) || (history.isError && !history.data)) {
    body = (
      <ErrorState
        title="Your skin analysis didn't load"
        description="We couldn't load your skin analysis right now. Please try again."
        onRetry={() => {
          if (profile.isError) void profile.refetch();
          if (history.isError) void history.refetch();
        }}
        retrying={profile.isFetching || history.isFetching}
      />
    );
  } else if (!profile.data || !history.data) {
    body = <SkinAnalysisSkeleton />;
  } else if (!selectedId) {
    body = <AnalysisIntro readiness={readiness} onStart={startAnalysis} problem={problemAlert} />;
  } else if (analysis.isError && !analysis.data) {
    // A malformed id (422) is as unknown as a missing or foreign analysis (404).
    body =
      isApiError(analysis.error) && (analysis.error.status === 404 || analysis.error.status === 422) ? (
        <EmptyState
          icon={SearchX}
          title="We couldn't find this analysis"
          description="It may have been removed, or the link may be incomplete."
          action={
            <ButtonLink href={SKIN_ANALYSIS_PATH} size="lg">
              Go to my skin analysis
            </ButtonLink>
          }
        />
      ) : (
        <ErrorState
          title="This analysis didn't load"
          description="We couldn't load your skin analysis right now. Please try again."
          onRetry={() => void analysis.refetch()}
          retrying={analysis.isFetching}
        />
      );
  } else if (!analysis.data) {
    body = <SkinAnalysisSkeleton label="Loading your skin report" />;
  } else {
    const current = analysis.data;
    const latestCompletedId = start.data && hasResult(start.data) ? start.data.id : items.find((item) => item.status === "COMPLETED")?.id;
    body = (
      <div className="flex flex-col gap-6">
        {hasResult(current) ? (
          <AnalysisReport
            analysis={current}
            isLatest={current.id === latestCompletedId && readiness.status === "ready"}
            profileChanged={profileChangedSince(snapshot, current)}
            onRunAgain={onStart}
            problem={problemAlert}
          />
        ) : current.status === "FAILED" ? (
          <section aria-labelledby={FAILED_HEADING_ID} className="flex flex-col items-center gap-4 rounded-panel border border-line bg-surface px-6 py-12 text-center shadow-soft">
            <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger">
              <CircleAlert className="size-7" />
            </span>
            <h2 id={FAILED_HEADING_ID} tabIndex={-1} className="text-xl font-bold tracking-tight text-ink outline-none sm:text-2xl">
              We couldn&apos;t complete this analysis
            </h2>
            <p className="max-w-md text-[0.9375rem] text-muted">Something went wrong while analysing your skin profile. Please try again.</p>
            {problemAlert}
            {onStart ? (
              <Button size="lg" onClick={onStart}>
                <RefreshCw aria-hidden="true" />
                Try again
              </Button>
            ) : (
              <ButtonLink href={SKIN_PROFILE_PATH} size="lg">
                Build my skin profile
                <ArrowRight aria-hidden="true" />
              </ButtonLink>
            )}
          </section>
        ) : (
          <EmptyState
            icon={Clock}
            title="This analysis is still in progress"
            description="It should only take a moment."
            action={
              <Button size="lg" onClick={() => void analysis.refetch()} aria-disabled={analysis.isFetching || undefined}>
                Check again
              </Button>
            }
          />
        )}
        {items.length > 1 ? <AnalysisHistory items={items} currentId={current.id} /> : null}
      </div>
    );
  }

  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10 md:pb-20">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <header className="flex flex-col gap-3">
        <Link
          href={ACCOUNT_PATH}
          className="inline-flex w-fit items-center gap-1 rounded-full text-sm font-semibold text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          My account
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">AI skin analysis</h1>
          <p className="text-sm text-muted">Your skin profile, analysed, with the products that suit it.</p>
        </div>
      </header>
      {body}
    </div>
  );
}

export function SkinAnalysisSkeleton({ label = "Loading your skin analysis" }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-6">
      <Skeleton className="h-64 rounded-hero" />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Skeleton className="h-72 rounded-panel" />
        <Skeleton className="h-72 rounded-panel" />
      </div>
    </div>
  );
}

export function SkinAnalysisPageSkeleton() {
  return (
    <div className="container-page flex flex-col gap-6 pt-6 pb-32 sm:gap-8 sm:pt-10">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <SkinAnalysisSkeleton />
    </div>
  );
}

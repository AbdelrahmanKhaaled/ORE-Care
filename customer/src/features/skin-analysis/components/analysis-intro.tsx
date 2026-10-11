"use client";

import { ArrowRight, CircleCheck, ClipboardList, Pencil, ScanFace, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

import { Button, ButtonLink } from "@/components/ui/button";
import { METRIC_ICONS } from "@/features/skin-analysis/components/metric-icons";
import { SKIN_METRICS, type AnalysisReadiness } from "@/features/skin-analysis/lib/skin-analysis";
import { SKIN_PROFILE_PATH, ageRangeLabel, preferenceLabel, type SkinProfileSnapshot } from "@/features/skin-profile/lib/skin-profile";

export const INTRO_HEADING_ID = "skin-analysis-intro-title";

const BENEFITS = [
  { title: "Analyse your skin profile", text: "Your skin type, goals and concerns, read together." },
  { title: "Score what matters", text: "Hydration, brightness, pores, sensitivity and texture." },
  { title: "Recommend products made for you", text: "Authentic products matched to your skin." },
];

interface AnalysisIntroProps {
  readiness: AnalysisReadiness;
  onStart: () => void;
  /** A failed start, shown above the button so the customer can try again. */
  problem?: ReactNode;
}

/** Before the first analysis: the app's AI Assistant intro, with the profile the analysis will read. */
export function AnalysisIntro({ readiness, onStart, problem }: AnalysisIntroProps) {
  return (
    <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr] lg:items-start lg:gap-10">
      <div className="flex flex-col gap-8">
        <section
          aria-labelledby={INTRO_HEADING_ID}
          className="relative isolate grid gap-8 overflow-hidden rounded-hero bg-brand-gradient-deep p-6 text-white shadow-glow sm:grid-cols-[1.3fr_1fr] sm:items-center sm:p-10"
        >
          <span aria-hidden="true" className="absolute -top-24 -left-20 -z-10 size-96 rounded-full bg-white/10 blur-3xl" />
          <span aria-hidden="true" className="absolute -right-24 -bottom-28 -z-10 size-80 rounded-full bg-violet-accent/45 blur-3xl" />
          <div className="flex flex-col gap-4">
            <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide backdrop-blur-md">
              <Sparkles aria-hidden="true" className="size-3.5" />
              AI powered
            </p>
            <h2 id={INTRO_HEADING_ID} tabIndex={-1} className="font-display text-4xl leading-tight font-semibold outline-none sm:text-5xl">
              Your personal skin assistant
            </h2>
            <p className="text-sm font-semibold tracking-[0.14em] text-white/80 uppercase">Analyse · Discover · Glow</p>
          </div>
          <ul aria-hidden="true" className="flex flex-col gap-2 max-sm:hidden">
            {SKIN_METRICS.map(({ metric, label }) => {
              const Icon = METRIC_ICONS[metric];
              return (
                <li key={metric} className="flex items-center gap-2.5 rounded-card border border-white/25 bg-white/15 px-3.5 py-2.5 text-sm font-semibold backdrop-blur-md">
                  <span className="flex size-7 items-center justify-center rounded-full bg-white/20">
                    <Icon className="size-3.5" />
                  </span>
                  {label}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h3 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Your personal beauty assistant</h3>
            <p className="text-[0.9375rem] text-muted">Discover your skin needs and get products matched to your skin profile.</p>
          </div>
          <ul className="flex flex-col gap-4">
            {BENEFITS.map(({ title, text }) => (
              <li key={title} className="flex items-start gap-4">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
                  <CircleCheck className="size-5" />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="font-bold text-ink">{title}</span>
                  <span className="text-sm text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex flex-col gap-4 lg:sticky lg:top-28">
        {readiness.status === "ready" ? (
          <ReadyCard snapshot={readiness.snapshot} />
        ) : (
          <section aria-labelledby="skin-analysis-needs-profile" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-6 shadow-soft">
            <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-lavender text-brand-600">
              <ClipboardList className="size-6" />
            </span>
            <div className="flex flex-col gap-1.5">
              <h3 id="skin-analysis-needs-profile" className="text-lg font-bold tracking-tight text-ink">
                Build your skin profile first
              </h3>
              <p className="text-sm text-muted">
                The analysis reads your skin type, goals and concerns. It takes three quick steps, and you can change your answers at any time.
              </p>
            </div>
            <ButtonLink href={SKIN_PROFILE_PATH} size="lg" className="w-full">
              Build my skin profile
              <ArrowRight aria-hidden="true" />
            </ButtonLink>
          </section>
        )}
        {problem}
        {readiness.status === "ready" ? (
          <Button size="lg" onClick={onStart} className="w-full">
            <ScanFace aria-hidden="true" />
            Start skin analysis
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function ReadyCard({ snapshot }: { snapshot: SkinProfileSnapshot }) {
  const chips = (items: { code: string; name: string }[], empty: string) =>
    items.length > 0 ? (
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.code} className="rounded-full bg-lavender px-3 py-1 text-[0.8125rem] font-semibold text-brand-700">
            {item.name}
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-sm text-muted">{empty}</p>
    );

  return (
    <section aria-labelledby="skin-analysis-profile-title" className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-6 shadow-soft">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <p className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-bold text-success">
            <CircleCheck aria-hidden="true" className="size-3.5" />
            Ready for analysis
          </p>
          <h3 id="skin-analysis-profile-title" className="text-lg font-bold tracking-tight text-ink">
            Your skin profile
          </h3>
        </div>
        <ButtonLink href={SKIN_PROFILE_PATH} variant="ghost" size="sm" aria-label="Edit skin profile">
          <Pencil aria-hidden="true" />
          Edit
        </ButtonLink>
      </div>
      <dl className="flex flex-col gap-4 text-sm">
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Skin type</dt>
            <dd className="font-semibold text-ink">{snapshot.skinType.name}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Age range</dt>
            <dd className="font-semibold text-ink">{ageRangeLabel(snapshot.ageRange)}</dd>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Product preference</dt>
          <dd className="font-semibold text-ink">{preferenceLabel(snapshot.productPreference)}</dd>
        </div>
        <div className="flex flex-col gap-2">
          <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Concerns</dt>
          <dd>{chips(snapshot.concerns, "No concerns chosen.")}</dd>
        </div>
        <div className="flex flex-col gap-2">
          <dt className="text-xs font-semibold tracking-wide text-muted uppercase">Beauty goals</dt>
          <dd>{chips(snapshot.goals, "No goals chosen.")}</dd>
        </div>
      </dl>
    </section>
  );
}

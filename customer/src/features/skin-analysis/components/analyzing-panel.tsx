"use client";

import { Check, ScanFace } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { METRIC_ICONS } from "@/features/skin-analysis/components/metric-icons";
import { ANALYSIS_STEPS, SKIN_METRICS } from "@/features/skin-analysis/lib/skin-analysis";
import { cn } from "@/lib/utils";

export const ANALYZING_HEADING_ID = "skin-analyzing-title";

/**
 * The app's "AI Analyzing" screen while `POST /skin-analysis` runs. The checklist moves on over
 * `durationMs`; its last step stays in progress until the backend answers.
 */
export function AnalyzingPanel({ durationMs }: { durationMs: number }) {
  const [done, setDone] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    const stepMs = Math.max(durationMs / ANALYSIS_STEPS.length, 1);
    const timer = setInterval(() => setDone((count) => Math.min(count + 1, ANALYSIS_STEPS.length - 1)), stepMs);
    return () => clearInterval(timer);
  }, [durationMs]);

  const current = ANALYSIS_STEPS[done];

  return (
    <section
      aria-labelledby={ANALYZING_HEADING_ID}
      aria-busy="true"
      className="relative isolate grid gap-10 overflow-hidden rounded-hero bg-brand-gradient-deep px-6 py-10 text-white shadow-glow sm:px-10 sm:py-14 lg:grid-cols-2 lg:items-center lg:gap-14 lg:p-16"
    >
      <span aria-hidden="true" className="absolute -top-28 -left-24 -z-10 size-96 rounded-full bg-white/10 blur-3xl" />
      <span aria-hidden="true" className="absolute -right-24 -bottom-32 -z-10 size-[28rem] rounded-full bg-violet-accent/45 blur-3xl" />

      <div aria-hidden="true" className="relative mx-auto flex size-64 items-center justify-center sm:size-72">
        <span className="absolute inset-0 animate-pulse-ring rounded-full border border-white/25" />
        <span className="absolute inset-5 rounded-full border border-white/30 bg-white/10 backdrop-blur-md" />
        <span className="absolute inset-12 animate-float rounded-full bg-[radial-gradient(circle_at_30%_25%,#ffffff_0%,var(--color-lavender-strong)_45%,var(--color-brand-400)_100%)] shadow-float" />
        <ScanFace strokeWidth={1.4} className="relative size-20 text-brand-700" />
        <ul className="absolute top-1/2 -right-4 flex -translate-y-1/2 flex-col gap-1.5 sm:-right-10">
          {SKIN_METRICS.map(({ metric, label }) => {
            const Icon = METRIC_ICONS[metric];
            return (
              <li key={metric} className="flex items-center gap-1.5 rounded-lg border border-white/40 bg-white/85 px-2 py-1 text-[0.6875rem] font-semibold text-brand-700 shadow-soft">
                <Icon className="size-3" />
                {label}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-col gap-8 text-center lg:text-left">
        <div className="flex flex-col gap-2">
          <h2 id={ANALYZING_HEADING_ID} ref={headingRef} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none sm:text-3xl">
            Analyzing your skin profile…
          </h2>
          <p className="text-white/75">Matching your answers to the right care</p>
        </div>

        <ol className="mx-auto flex w-full max-w-sm flex-col gap-4 text-left lg:mx-0">
          {ANALYSIS_STEPS.map((step, index) => {
            const complete = index < done;
            return (
              <li key={step} className={cn("flex items-center gap-3 text-[0.9375rem]", complete || index === done ? "font-semibold" : "text-white/65")}>
                {complete ? (
                  <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success">
                    <Check strokeWidth={3} className="size-4" />
                  </span>
                ) : (
                  <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-white/40">
                    <span className={cn("size-2.5 rounded-full bg-white", index === done ? "animate-pulse" : "opacity-50")} />
                  </span>
                )}
                {step}
                <span className="sr-only">{complete ? "(done)" : index === done ? "(in progress)" : "(waiting)"}</span>
              </li>
            );
          })}
        </ol>

        <div
          role="progressbar"
          aria-label="Skin analysis progress"
          aria-valuemin={0}
          aria-valuemax={ANALYSIS_STEPS.length}
          aria-valuenow={done}
          aria-valuetext={`Step ${done + 1} of ${ANALYSIS_STEPS.length}: ${current}`}
          className="mx-auto h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-white/20 lg:mx-0"
        >
          <div className="h-full rounded-full bg-white transition-[width] duration-700 ease-out" style={{ width: `${((done + 0.5) / ANALYSIS_STEPS.length) * 100}%` }} />
        </div>
      </div>
    </section>
  );
}

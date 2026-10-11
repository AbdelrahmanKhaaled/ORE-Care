import { Check, Sparkles } from "lucide-react";

import { Logo } from "@/components/brand/logo";

const BENEFITS = [
  "AI skin analysis in three quick steps",
  "Routines matched to your skin type and concerns",
  "Authentic brands, delivered or ready for pickup",
];

const METRICS = [
  { label: "Hydration", value: 82 },
  { label: "Brightness", value: 68 },
  { label: "Pores", value: 74 },
  { label: "Sensitivity", value: 41 },
  { label: "Texture", value: 77 },
];

/**
 * Desktop brand panel for the sign-in pages. It combines the splash wash, the intro checklist
 * and the "Analyzing your skin profile" metric card from the app into one composition.
 */
export function AuthShowcase() {
  return (
    <aside className="bg-splash relative hidden overflow-hidden bg-lavender lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
      <span aria-hidden="true" className="absolute -top-24 -left-24 size-96 rounded-full bg-violet-accent/15 blur-3xl" />
      <span aria-hidden="true" className="absolute right-[-6rem] bottom-[-6rem] size-[28rem] rounded-full bg-brand-500/15 blur-3xl" />

      <Logo size="lg" href="/" preload />

      <div className="relative flex max-w-lg flex-col gap-8">
        <h2 className="font-display text-5xl leading-[1.05] font-semibold text-ink xl:text-6xl">
          Beauty that <span className="text-brand-gradient italic">understands</span> your skin.
        </h2>
        <ul className="flex flex-col gap-4">
          {BENEFITS.map((benefit) => (
            <li key={benefit} className="flex items-center gap-3 text-[0.9375rem] font-medium text-ink-soft">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                <Check aria-hidden="true" strokeWidth={3} className="size-3.5" />
              </span>
              {benefit}
            </li>
          ))}
        </ul>
      </div>

      <div aria-hidden="true" className="relative flex animate-float items-end gap-4 self-end">
        <div className="w-64 rounded-panel border border-white/70 bg-white/75 p-5 shadow-float backdrop-blur-xl">
          <div className="mb-4 flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-brand-700 uppercase">
            <Sparkles className="size-4" />
            AI skin report
          </div>
          <ul className="flex flex-col gap-3">
            {METRICS.map((metric) => (
              <li key={metric.label} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs font-semibold text-ink-soft">
                  <span>{metric.label}</span>
                  <span className="text-brand-600">{metric.value}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-brand-100">
                  <div className="h-full rounded-full bg-brand-gradient" style={{ width: `${metric.value}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
}

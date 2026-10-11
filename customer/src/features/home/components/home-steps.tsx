"use client";

import Image from "next/image";
import { Check, ChevronLeft, ChevronRight, Droplets, ShieldCheck, Sparkles, UserCheck } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

function AnalyzeVisual() {
  return (
    <div className="relative mt-auto h-[270px] sm:h-[290px] w-full overflow-hidden rounded-2xl bg-gradient-to-b">
      {/* Girl model with AI face scanning dots and frame */}
      <div className="absolute -bottom-1 -left-2 h-[106%] w-[62%] sm:w-[60%]">
        <Image
          src="/images/step1-girl-trimmed.webp"
          alt="AI Skin Analysis"
          fill
          sizes="(min-width: 1024px) 260px, 50vw"
          className="object-contain object-bottom select-none"
        />
      </div>

      {/* Floating Info Cards */}
      <div className="absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2 flex w-[50%] sm:w-[48%] flex-col gap-2.5 z-10">
        <div className="flex items-center gap-2 sm:gap-2.5 rounded-xl border border-white/80 bg-white/95 p-2 sm:p-2.5 shadow-[0_4px_14px_rgba(36,29,94,0.06)] backdrop-blur-xs">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Sparkles className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold text-muted leading-tight">Skin Type</span>
            <span className="block truncate text-xs font-bold text-ink leading-tight">Combination</span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 rounded-xl border border-white/80 bg-white/95 p-2 sm:p-2.5 shadow-[0_4px_14px_rgba(36,29,94,0.06)] backdrop-blur-xs">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <ShieldCheck className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold text-muted leading-tight">Concerns</span>
            <span className="block truncate text-xs font-bold text-ink leading-tight">Acne, Pores</span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 rounded-xl border border-white/80 bg-white/95 p-2 sm:p-2.5 shadow-[0_4px_14px_rgba(36,29,94,0.06)] backdrop-blur-xs">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <UserCheck className="size-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-semibold text-muted leading-tight">Skin Goals</span>
            <span className="block truncate text-xs font-bold text-ink leading-tight">Clear & Glowing</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function RoutineVisual() {
  return (
    <div className="relative mt-auto flex h-[270px] sm:h-[290px] w-full items-end justify-center overflow-hidden rounded-2xl bg-gradient-to-b" style={{ marginBottom: "-25px" }}>
      <div className="relative w-[255px] sm:w-[270px] h-[350px] -mb-28 sm:-mb-24">
        <Image
          src="/images/step2-phone-trimmed.webp"
          alt="Personalized Routine Mockup"
          fill
          sizes="(min-width: 1024px) 280px, 60vw"
          className="object-contain object-top drop-shadow-[0_16px_36px_rgba(36,29,94,0.16)] select-none"
        />
      </div>
    </div>
  );
}

function MatchVisual() {
  return (
    <div className="relative mt-auto flex h-[270px] sm:h-[290px] w-full items-center justify-center p-2 rounded-2xl bg-gradient-to-b">
      <div className="w-full rounded-2xl border border-white/80 bg-white/95 p-3.5 sm:p-4.5 shadow-[0_6px_20px_rgba(36,29,94,0.06)] backdrop-blur-xs">
        {/* Header */}
        <div className="mb-3.5 flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-500">
            <Droplets className="size-4" />
          </span>
          <div>
            <p className="text-xs sm:text-sm font-extrabold text-ink leading-tight">Perfect Match</p>
            <p className="text-[10px] sm:text-[11px] font-medium text-muted leading-tight">95% match for your skin</p>
          </div>
        </div>

        {/* Content: Image on left, checklist on right */}
        <div className="grid grid-cols-[1fr_1.15fr] items-center gap-3">
          <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-line/50 shadow-xs">
            <Image
              src="/images/step3-product.webp"
              alt="ORÈ CARE Skincare Product"
              fill
              sizes="(min-width: 1024px) 150px, 35vw"
              className="object-cover"
            />
          </div>

          <ul className="flex flex-col gap-2.5">
            {[
              "Hydrating",
              "Non-comedogenic",
              "Fragrance-free",
              "Dermatologist tested",
            ].map((feature) => (
              <li key={feature} className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-ink-soft">
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-600">
                  <Check className="size-2.5" strokeWidth={3} />
                </span>
                <span className="truncate">{feature}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

const STEPS: { title: string; text: string; visual: ReactNode }[] = [
  {
    title: "Analyze Your Skin",
    text: "Take a quick selfie or answer a few questions about your skin concerns.",
    visual: <AnalyzeVisual />,
  },
  {
    title: "Build Your Personalized Routine",
    text: "Our AI analyzes your skin and creates a custom routine tailored to your unique needs.",
    visual: <RoutineVisual />,
  },
  {
    title: "Recommend Products That Match You",
    text: "Get curated product recommendations from trusted brands, powered by ingredient intelligence.",
    visual: <MatchVisual />,
  },
];

export function HomeSteps() {
  const railRef = useRef<HTMLOListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    setEdges({
      start: rail.scrollLeft <= 4,
      end: rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const scroll = (direction: 1 | -1) => {
    const rail = railRef.current;
    if (!rail) return;
    const card = rail.firstElementChild as HTMLElement | null;
    rail.scrollBy({ left: direction * ((card?.offsetWidth ?? rail.clientWidth) + 24), behavior: "smooth" });
  };

  const arrowClass =
    "flex size-10 items-center justify-center rounded-full border border-white bg-white/90 text-brand-600 shadow-[0_4px_14px_rgba(36,29,94,0.06)] transition-all hover:bg-white hover:shadow-md hover:scale-105 disabled:opacity-40 disabled:hover:scale-100 disabled:shadow-none";

  return (
    <section
      id="how-it-works"
      aria-labelledby="home-steps"
      className="relative w-full overflow-hidden scroll-mt-24 py-16 sm:py-20 lg:py-16"
    >
      {/* Background Graphic from Image 2 */}
      <div className="absolute inset-0 z-0 pointer-events-none select-none">
        <Image
          src="/images/steps-bg.webp"
          alt=""
          fill
          priority={false}
          className="object-cover object-right"
        />
      </div>

      <div className="container-page relative z-10 flex flex-col gap-8 sm:gap-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex max-w-xl flex-col gap-2">
            <p className="text-xs font-bold tracking-[0.16em] text-brand-600 uppercase">How it works</p>
            <h2 id="home-steps" className="text-2xl font-extrabold tracking-tight text-ink sm:text-[2.25rem] sm:leading-tight">
              Your AI Beauty <br className="hidden sm:inline" />
              <span className="text-[#6440FE]">Assistant in 3 Simple Steps</span>
            </h2>
            <p className="text-sm text-muted sm:text-[0.9375rem] leading-relaxed">
              Get personalized skincare recommendations in minutes with our advanced AI technology.
            </p>
          </div>
          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              aria-label="Previous step"
              className={arrowClass}
              disabled={edges.start}
              onClick={() => scroll(-1)}
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Next step"
              className={arrowClass}
              disabled={edges.end}
              onClick={() => scroll(1)}
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </div>
        </div>

        <ol
          ref={railRef}
          onScroll={measure}
          className="scrollbar-none -mx-5 grid snap-x snap-mandatory scroll-px-5 auto-cols-[88%] grid-flow-col gap-6 overflow-x-auto px-5 pb-2 sm:auto-cols-[65%] md:auto-cols-[48%] lg:mx-0 lg:auto-cols-fr lg:grid-flow-row lg:grid-cols-3 lg:overflow-visible lg:px-0"
        >
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex snap-start flex-col justify-between rounded-[28px] border border-white/80 bg-white/95 p-6 shadow-[0_12px_36px_-12px_rgba(36,29,94,0.08)] backdrop-blur-xs transition-shadow hover:shadow-[0_16px_44px_-12px_rgba(36,29,94,0.12)] h-[300px] sm:min-h-[460px]"
            >
              <div className="flex items-start gap-3.5 mb-4">
                <span className="flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-full bg-[#6440FE] text-sm sm:text-base font-extrabold text-white shadow-[0_4px_12px_rgba(100,64,254,0.3)]">
                  {index + 1}
                </span>
                <div className="flex flex-col">
                  <h3 className="text-base sm:text-lg font-bold text-ink leading-snug">{step.title}</h3>
                  <p className="mt-1 text-xs text-muted leading-relaxed">{step.text}</p>
                </div>
              </div>

              {step.visual}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

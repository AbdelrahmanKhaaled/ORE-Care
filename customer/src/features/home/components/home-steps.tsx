"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight, CircleAlert, ClipboardList, Droplets, Pencil, ShieldCheck, Target, Trash2, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** Topics only: a sample answer here would look like a result of the visitor. */
function TopicsVisual({ topics }: { topics: { icon: LucideIcon; label: string }[] }) {
  return (
    <ul className="mt-auto flex h-[270px] w-full flex-col justify-center gap-2.5 p-2 sm:h-[290px]">
      {topics.map(({ icon: Icon, label }) => (
        <li key={label} className="flex items-center gap-3 rounded-xl border border-white/80 bg-white/95 p-3 text-sm font-bold text-ink shadow-[0_4px_14px_rgba(36,29,94,0.06)]">
          <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Icon className="size-4" />
          </span>
          {label}
        </li>
      ))}
    </ul>
  );
}

function ProductVisual() {
  return (
    <div className="relative mt-auto h-[270px] w-full overflow-hidden rounded-2xl sm:h-[290px]">
      <Image src="/images/step3-product.webp" alt="" fill sizes="(min-width: 1024px) 380px, 85vw" className="object-cover" />
    </div>
  );
}

const STEPS: { title: string; text: string; visual: ReactNode }[] = [
  {
    title: "Tell Us About Your Skin",
    text: "Answer a few short questions. Skip what is optional, and choose “Not sure” whenever you like.",
    visual: (
      <TopicsVisual
        topics={[
          { icon: Droplets, label: "Skin type and sensitivity" },
          { icon: CircleAlert, label: "Your concerns" },
          { icon: Target, label: "Your goals" },
          { icon: ShieldCheck, label: "Allergies you know about" },
        ]}
      />
    ),
  },
  {
    title: "Keep Your Skin Profile",
    text: "See your answers in one place. Nothing is measured or diagnosed: it is what you told us.",
    visual: (
      <TopicsVisual
        topics={[
          { icon: ClipboardList, label: "A summary of your answers" },
          { icon: Pencil, label: "Change them at any time" },
          { icon: Trash2, label: "Delete them at any time" },
        ]}
      />
    ),
  },
  {
    title: "See Recommended Products",
    text: "If you allow it, we use your answers to suggest products from trusted brands.",
    visual: <ProductVisual />,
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
              Your Skin Profile <br className="hidden sm:inline" />
              <span className="text-[#6440FE]">in 3 Simple Steps</span>
            </h2>
            <p className="text-sm text-muted sm:text-[0.9375rem] leading-relaxed">
              It starts with your own answers and takes a few minutes.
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

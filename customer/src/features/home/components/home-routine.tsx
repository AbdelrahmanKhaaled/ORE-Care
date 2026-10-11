"use client";

import Image from "next/image";
import Link from "next/link";
import { Droplets, Moon, Plus, ShieldCheck, Sparkles, Sun, Target } from "lucide-react";
import { useId, useState } from "react";

import { categoryHref } from "@/features/catalog/lib/catalog-routes";
import { cn } from "@/lib/utils";

interface RoutineStep {
  name: string;
  brandSize: string;
  price: string;
  categorySlug: string;
  imageUrl: string;
}

const ROUTINES: Record<"morning" | "evening", { label: string; icon: typeof Sun; steps: RoutineStep[] }> = {
  morning: {
    label: "Morning Routine",
    icon: Sun,
    steps: [
      {
        name: "Gentle Cleanser",
        brandSize: "CeraVe • 100ml",
        price: "$18.00",
        categorySlug: "cleansers",
        imageUrl: "/images/routine-prod-1.webp",
      },
      {
        name: "Hydrating Toner",
        brandSize: "The Ordinary • 100ml",
        price: "$24.00",
        categorySlug: "serums",
        imageUrl: "/images/routine-prod-2.webp",
      },
      {
        name: "Daily Moisturizer",
        brandSize: "VICHY • 50ml",
        price: "$38.00",
        categorySlug: "moisturizers",
        imageUrl: "/images/routine-prod-3.webp",
      },
      {
        name: "UV Protect SPF 50",
        brandSize: "La Roche-Posay • 50ml",
        price: "$32.00",
        categorySlug: "sunscreen",
        imageUrl: "/images/routine-prod-4.webp",
      },
    ],
  },
  evening: {
    label: "Evening Routine",
    icon: Moon,
    steps: [
      {
        name: "Deep Cleanser",
        brandSize: "CeraVe • 150ml",
        price: "$20.00",
        categorySlug: "cleansers",
        imageUrl: "/images/routine-prod-1.webp",
      },
      {
        name: "Targeted Treatment",
        brandSize: "The Ordinary • 30ml",
        price: "$16.00",
        categorySlug: "treatments",
        imageUrl: "/images/routine-prod-2.webp",
      },
      {
        name: "Repair Serum",
        brandSize: "COSRX • 50ml",
        price: "$26.00",
        categorySlug: "serums",
        imageUrl: "/images/routine-prod-3.webp",
      },
      {
        name: "Night Moisturizer",
        brandSize: "VICHY • 50ml",
        price: "$42.00",
        categorySlug: "moisturizers",
        imageUrl: "/images/routine-prod-3.webp",
      },
    ],
  },
};

const BENEFITS = [
  { icon: Droplets, title: "Deep Hydration", text: "Keeps your skin plump & healthy" },
  { icon: Target, title: "Acne Control", text: "Helps reduce breakouts & blemishes" },
  { icon: ShieldCheck, title: "Stronger Skin Barrier", text: "Repairs and protects your skin" },
  { icon: Sparkles, title: "Natural Glow", text: "Reveals brighter, more radiant skin" },
];

const PROFILE = ["Combination Skin", "Acne Concern", "Clear & Hydrated Goal"];

export function HomeRoutine() {
  const [period, setPeriod] = useState<keyof typeof ROUTINES>("morning");
  const baseId = useId();
  const routine = ROUTINES[period];

  return (
    <section
      id="routine"
      aria-labelledby="home-routine"
      className="relative w-full overflow-hidden scroll-mt-24 py-16 sm:py-20 lg:py-24"
    >
      {/* Background Graphic: Serene Lavender Hijab Model */}
      <div className="absolute inset-0 z-0 pointer-events-none select-none">
        <Image
          src="/images/routine-bg.webp"
          alt=""
          fill
          priority={false}
          className="object-cover object-right"
        />
        {/* Soft gradient wash on left side to ensure perfect text contrast */}
        <div className="absolute inset-0 bg-gradient-to-r from-white/95 via-white/70 to-transparent lg:from-white/90 lg:via-white/40" />
      </div>

      <div className="container-page relative z-10 grid gap-8 lg:grid-cols-[400px_1fr] xl:grid-cols-[430px_1fr] lg:gap-14 items-start">
        {/* Left Floating White Card with Routine Steps */}
        <div className="flex flex-col gap-4 rounded-[28px] border border-white/80 bg-white/95 p-5 sm:p-6 shadow-[0_12px_40px_rgba(36,29,94,0.08)] backdrop-blur-xs">
          {/* Routine Tabs Header */}
          <div
            role="tablist"
            aria-label="Routine time of day"
            className="flex items-center gap-2 border-b border-line/40 pb-3"
          >
            {(Object.keys(ROUTINES) as (keyof typeof ROUTINES)[]).map((key) => {
              const { label, icon: Icon } = ROUTINES[key];
              const selected = key === period;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`${baseId}-${key}`}
                  aria-selected={selected}
                  aria-controls={`${baseId}-panel`}
                  onClick={() => setPeriod(key)}
                  className={cn(
                    "relative flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition-all",
                    selected ? "bg-[#EDE9FE] text-[#6440FE]" : "text-muted hover:text-ink",
                  )}
                >
                  <Icon aria-hidden="true" className={cn("size-4", selected ? "text-[#6440FE]" : "text-muted")} />
                  {label}
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-3 left-3 right-3 h-0.5 rounded-full bg-[#6440FE]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Product Items */}
          <ol
            id={`${baseId}-panel`}
            role="tabpanel"
            aria-labelledby={`${baseId}-${period}`}
            className="flex flex-col gap-3 mt-1"
          >
            {routine.steps.map((step) => (
              <li key={step.name}>
                <Link
                  href={categoryHref(step.categorySlug)}
                  className="group flex items-center gap-3.5 rounded-2xl p-2 transition-colors hover:bg-canvas"
                >
                  <div className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-white border border-line/60 p-1 shadow-2xs">
                    <Image
                      src={step.imageUrl}
                      alt={step.name}
                      fill
                      sizes="56px"
                      className="object-contain p-1"
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col justify-center">
                    <span className="truncate text-xs sm:text-sm font-extrabold text-ink group-hover:text-brand-600 transition-colors">
                      {step.name}
                    </span>
                    <span className="text-[11px] text-muted">
                      {step.brandSize}
                    </span>
                    <span className="text-xs font-bold text-ink mt-0.5">
                      {step.price}
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className="flex size-7 sm:size-8 shrink-0 items-center justify-center rounded-full bg-[#6440FE] text-white shadow-xs transition-transform group-hover:scale-110"
                  >
                    <Plus className="size-3.5 sm:size-4" strokeWidth={2.5} />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>

        {/* Right Content */}
        <div className="flex flex-col gap-6 lg:pt-2">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold tracking-[0.16em] text-[#6440FE] uppercase">Personalized for you</p>
            <h2 id="home-routine" className="text-2xl sm:text-[2.25rem] font-extrabold tracking-tight text-ink leading-tight">
              A routine made just <br className="hidden sm:inline" />
              for your skin
            </h2>
            <p className="max-w-lg text-sm sm:text-[0.9375rem] text-muted leading-relaxed">
              Based on your skin analysis, we create a personalized routine that targets your unique concerns and helps you achieve your skincare goals.
            </p>
          </div>

          {/* 4 Benefits Stack */}
          <div className="flex flex-col gap-3.5 max-w-md">
            {BENEFITS.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex items-center gap-3.5">
                <span className="flex size-9 sm:size-10 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6440FE]">
                  <Icon aria-hidden="true" className="size-4 sm:size-4.5" />
                </span>
                <div className="flex flex-col">
                  <span className="text-xs sm:text-sm font-bold text-ink leading-snug">{title}</span>
                  <span className="text-[11px] sm:text-xs text-muted leading-snug">{text}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Your Skin Profile */}
          <div className="flex flex-col gap-2.5 pt-2">
            <p className="text-xs sm:text-sm font-bold text-ink">Your Skin Profile</p>
            <div className="flex flex-wrap gap-2">
              {PROFILE.map((chip) => (
                <span
                  key={chip}
                  className="inline-flex items-center rounded-full bg-[#EDE9FE] px-3.5 py-1.5 text-xs font-semibold text-[#6440FE]"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Cursive handwritten calligraphic text matching Image 1 */}
        <div className="hidden lg:block absolute right-8 xl:right-16 bottom-20 xl:bottom-24 -rotate-6 select-none pointer-events-none z-10">
          <p className="font-serif italic text-2xl xl:text-3xl font-extrabold text-[#6440FE] leading-tight drop-shadow-[0_2px_10px_rgba(100,64,254,0.15)]">
            Healthier Skin
            <br />
            <span className="ml-4">Happier You</span>
          </p>
        </div>
      </div>
    </section>
  );
}

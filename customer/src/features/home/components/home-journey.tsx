"use client";

import Image from "next/image";
import {
  ArrowRight,
  Compass,
  Gem,
  HeartHandshake,
  Layers,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  Truck,
} from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import { AI_ANALYSIS_HREF } from "@/config/navigation";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { HOME_MEDIA } from "@/features/home/lib/home-media";

/* -------------------------------------------------------------------------- */
/*                                WHY ORÉ CARE                                */
/* -------------------------------------------------------------------------- */

const WHY_CARDS = [
  {
    icon: Sparkles,
    title: "AI Skin Intelligence",
    text: "Advanced analysis for real results",
  },
  {
    icon: Gem,
    title: "Premium Product Curation",
    text: "Only trusted, high-quality brands",
  },
  {
    icon: HeartHandshake,
    title: "Personalized Recommendations",
    text: "Products that match your unique needs",
  },
  {
    icon: Truck,
    title: "Fast & Reliable Delivery",
    text: "Beauty at your doorstep, wherever you are",
  },
];

/* -------------------------------------------------------------------------- */
/*                                TESTIMONIALS                                */
/* -------------------------------------------------------------------------- */

const TESTIMONIALS = [
  {
    name: "Sarah M.",
    avatar: HOME_MEDIA.avatars[0],
    quote:
      "The AI skin analysis was incredibly accurate! I found the perfect products for my skin and my acne has improved so much.",
  },
  {
    name: "Jessica L.",
    avatar: HOME_MEDIA.avatars[1],
    quote:
      "I love how personalized the recommendations are. The routine really works and my skin has never looked better!",
  },
  {
    name: "Emily R.",
    avatar: HOME_MEDIA.avatars[2],
    quote:
      "Fast shipping, authentic products, and amazing customer service. ORÉ CARE is now my go-to for all things skincare!",
  },
];

/* -------------------------------------------------------------------------- */
/*                                 APP SECTION                                */
/* -------------------------------------------------------------------------- */

const APP_FEATURES = [
  { icon: ScanFace, text: "AI skin analysis on the go" },
  { icon: Layers, text: "Personalized routines" },
  { icon: Tag, text: "Exclusive app deals" },
  { icon: Compass, text: "Track your progress" },
];

function AppleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 fill-current">
      <path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.46-.03-.01-2.3-.88-2.29-3.52ZM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.65-1.05 1.68-.92 2.67.97.08 1.96-.49 2.56-1.22Z" />
    </svg>
  );
}

function PlayMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0">
      <path fill="#4285F4" d="M4.2 2.3c-.25.27-.4.68-.4 1.2v17c0 .52.15.93.4 1.2l9.5-9.7-9.5-9.7Z" />
      <path fill="#FBBC04" d="m17 15.3-3.3-3.3 3.3-3.3 3.9 2.2c1.1.63 1.1 1.65 0 2.28L17 15.3Z" />
      <path fill="#EA4335" d="M17 15.3 13.7 12l-9.5 9.7c.35.37.93.42 1.58.05L17 15.3Z" />
      <path fill="#34A853" d="M17 8.7 5.78 2.25c-.65-.37-1.23-.32-1.58.05L13.7 12 17 8.7Z" />
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/*                               MAIN COMPONENT                               */
/* -------------------------------------------------------------------------- */

export function HomeJourney() {
  return (
    <section
      id="about"
      aria-label="Why ORÈ CARE, Customer Reviews, and Mobile App"
      className="relative w-full overflow-hidden scroll-mt-24 pt-16 sm:pt-20 lg:pt-24 pb-12 sm:pb-8"
    >
      {/* Background Graphic from Image 2 */}
      <div className="absolute inset-0 z-0 pointer-events-none select-none">
        <Image
          src="/images/journey-bg.webp"
          alt=""
          fill
          priority={false}
          className="object-cover object-center"
        />
      </div>

      <div className="container-page relative z-10 flex flex-col gap-14 sm:gap-18 lg:gap-16">
        {/* ==================================================================== */}
        {/* SECTION 1: WHY ORÉ CARE                                              */}
        {/* ==================================================================== */}
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-2 text-left">
            <p className="text-xs font-bold tracking-[0.16em] text-[#6440FE] uppercase">
              Why ORÉ CARE
            </p>
            <h2
              id="home-why"
              className="text-2xl sm:text-[2.25rem] font-extrabold tracking-tight text-ink leading-tight"
            >
              More Than Beauty Products <br className="hidden sm:inline" />
              <span className="text-[#6440FE]">A Smarter Way to Care for Your Skin</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
            {WHY_CARDS.map((item) => (
              <div
                key={item.title}
                className="flex items-center gap-3 rounded-[22px] border border-white/80 bg-white/95 p-4 sm:p-4.5 shadow-[0_4px_20px_rgba(36,29,94,0.04)] backdrop-blur-xs transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
              >
                <span className="flex size-11 sm:size-12 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6440FE]">
                  <item.icon className="size-5 sm:size-5.5" />
                </span>
                <div className="flex flex-col min-w-0">
                  <h3 className="text-xs sm:text-[13px] font-bold text-ink leading-tight">
                    {item.title}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-muted leading-tight mt-1">
                    {item.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ==================================================================== */}
        {/* SECTION 2: WHAT OUR CUSTOMERS SAY                                    */}
        {/* ==================================================================== */}
        <div id="reviews" className="flex scroll-mt-24 flex-col gap-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-2 text-left">
              <h2
                id="home-testimonials"
                className="text-2xl sm:text-[2.25rem] font-extrabold tracking-tight text-ink leading-tight"
              >
                What Our Customers Say
              </h2>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">
                Real stories from people who found their glow with ORÉ CARE.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Star className="size-8 sm:size-9 fill-[#FBBF24] text-[#FBBF24] shrink-0" />
              <div className="flex flex-col">
                <span className="text-xl sm:text-2xl font-black text-ink leading-none">
                  4.9/5
                </span>
                <span className="text-[10px] sm:text-[11px] font-medium text-muted mt-1 leading-tight">
                  Loved by 50,000+ skincare shoppers
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {TESTIMONIALS.map((item) => (
              <div
                key={item.name}
                className="flex flex-col justify-between rounded-[24px] border border-white/80 bg-white/95 p-5 sm:p-6 shadow-[0_4px_20px_rgba(36,29,94,0.04)] backdrop-blur-xs transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center gap-3">
                    <div className="relative size-11 sm:size-12 shrink-0 overflow-hidden rounded-full ring-2 ring-[#EDE9FE]">
                      <CatalogImage
                        src={item.avatar}
                        alt={item.name}
                        sizes="48px"
                        className="object-cover"
                      />
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-extrabold text-ink leading-snug">
                        {item.name}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted leading-tight mt-0.5">
                        <ShieldCheck className="size-3 text-brand-600" />
                        Verified Customer
                      </span>
                      <div
                        className="flex items-center gap-0.5 mt-1"
                        aria-label="5 stars rating"
                      >
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className="size-3 fill-[#FBBF24] text-[#FBBF24]"
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  <blockquote className="mt-4 text-xs sm:text-[13px] leading-relaxed text-ink-soft">
                    &ldquo;{item.quote}&rdquo;
                  </blockquote>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ==================================================================== */}
        {/* SECTION 3: TAKE YOUR SKINCARE JOURNEY ANYWHERE                      */}
        {/* ==================================================================== */}
        <div
          id="app"
          aria-labelledby="home-app"
          className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[1.1fr_1.15fr_0.9fr] xl:grid-cols-[1.15fr_1.2fr_0.85fr] lg:gap-4 pt-2"
        >
          {/* Column 1: Links of apps & CTA */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#6440FE]/20 bg-white/80 px-3 py-1 shadow-xs backdrop-blur-xs w-fit">
                <Image
                  src="/brand/ore-care-logo-mark.png"
                  alt="ORÈ CARE"
                  width={22}
                  height={16}
                  className="object-contain"
                />
                <span className="text-[11px] font-bold tracking-wider text-[#6440FE] uppercase">
                  Official Mobile App
                </span>
              </div>
              <h2
                id="home-app"
                className="text-2xl sm:text-[2.25rem] font-extrabold tracking-tight text-ink leading-tight"
              >
                Take Your Skincare <br />
                Journey Anywhere
              </h2>
              <p className="max-w-md text-xs sm:text-sm text-muted leading-relaxed">
                Download the ORÉ CARE app for AI skin analysis, personalized routines, exclusive deals, and more.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
              {/* Apple App Store */}
              <div
                role="button"
                tabIndex={0}
                className="flex h-11 items-center gap-2 rounded-xl bg-black px-3.5 py-1.5 text-white shadow-xs select-none transition-transform hover:scale-105 active:scale-95 cursor-pointer"
              >
                <AppleMark />
                <div className="flex flex-col text-left leading-none">
                  <span className="text-[8.5px] text-white/80 font-medium">Download on the</span>
                  <span className="text-xs font-bold text-white tracking-tight mt-0.5">App Store</span>
                </div>
              </div>

              {/* Google Play */}
              <div
                role="button"
                tabIndex={0}
                className="flex h-11 items-center gap-2 rounded-xl bg-black px-3.5 py-1.5 text-white shadow-xs select-none transition-transform hover:scale-105 active:scale-95 cursor-pointer"
              >
                <PlayMark />
                <div className="flex flex-col text-left leading-none">
                  <span className="text-[7.5px] text-white/80 font-medium tracking-wider uppercase">GET IT ON</span>
                  <span className="text-xs font-bold text-white tracking-tight mt-0.5">Google Play</span>
                </div>
              </div>

              {/* Start Skin Analysis CTA */}
              <ButtonLink
                href={AI_ANALYSIS_HREF}
                className="h-11 rounded-full bg-[#6440FE] px-5 text-xs sm:text-sm font-bold text-white shadow-md hover:bg-[#5230e0] transition-colors gap-2"
              >
                Start Skin Analysis
                <ArrowRight className="size-4" />
              </ButtonLink>
            </div>
          </div>

          {/* Column 2: Mockups Image (Image 3) */}
          <div className="relative flex items-end justify-center w-full h-[340px] sm:h-[400px] lg:h-[300px] mb-[-110px]">
            <div className="relative w-full max-w-[460px] h-full flex items-end justify-center " >
              <Image
                src="/images/app-phones.png"
                alt="ORÈ CARE Mobile App Mockup"
                fill
                sizes="(min-width: 1024px) 460px, 85vw"
                className="object-contain object-bottom drop-shadow-[0_16px_36px_rgba(100,64,254,0.12)] select-none"
              />
            </div>
          </div>

          {/* Column 3: The Feature List on the right */}
          <div className="flex flex-col gap-3 w-full max-w-sm lg:max-w-none justify-center">
            {APP_FEATURES.map((item) => (
              <div
                key={item.text}
                className="flex items-center gap-3.5 rounded-2xl border border-white/80 bg-white/95 px-4 py-3.5 shadow-[0_4px_16px_rgba(36,29,94,0.04)] backdrop-blur-xs transition-transform duration-200 hover:-translate-y-0.5"
              >
                <span className="flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6440FE]">
                  <item.icon className="size-4" />
                </span>
                <span className="text-xs sm:text-[13px] font-bold text-ink leading-snug">
                  {item.text}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// Re-exports for modularity
export { HomeJourney as HomeWhy };
export { HomeJourney as HomeTestimonials };
export { HomeJourney as HomeApp };

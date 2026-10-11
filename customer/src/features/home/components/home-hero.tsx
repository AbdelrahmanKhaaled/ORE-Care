import { ArrowRight, Heart, Leaf, ScanFace, Sparkles, Star, Truck } from "lucide-react";
import Image from "next/image";

import { ButtonLink } from "@/components/ui/button";
import { AI_ANALYSIS_HREF, SKIN_QUIZ_HREF } from "@/config/navigation";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { HOME_MEDIA } from "@/features/home/lib/home-media";

const FEATURES = [
  { icon: ScanFace, title: "AI Skin Analysis", text: "Get personalized recommendations" },
  { icon: Leaf, title: "Curated Products", text: "Premium skincare & beauty essentials" },
  { icon: Heart, title: "Track Your Favorites", text: "Save products to your wishlist" },
  { icon: Truck, title: "Fast & Reliable Delivery", text: "Beauty at your doorstep" },
];

export function HomeHero() {
  return (
    <section
      aria-labelledby="home-hero"
      className="relative w-full overflow-hidden bg-[#F2EEFD]"
    >
      {/* Background with abstract pastel purple waves and circles */}
      <Image
        src="/images/hero-bg.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="pointer-events-none select-none object-cover object-center"
        quality={90}
      />

      <div className="container-page relative z-10 grid items-end gap-8 pt-6 lg:min-h-[500px] lg:grid-cols-[1.1fr_1.05fr_1fr] lg:gap-4 xl:min-h-[550px] xl:grid-cols-[1.5fr_1.1fr_1fr] xl:gap-8">
        {/* Left Column: Heading, intro, buttons, customer rating */}
        <div className="flex animate-fade-up flex-col gap-5 self-center py-6 sm:gap-6 lg:py-10">
          <span className="inline-block text-xs font-bold tracking-[0.18em] text-brand-600 uppercase">
            Beauty powered by AI
          </span>

          <h1
            id="home-hero"
            className="text-3xl font-extrabold leading-[1.12] tracking-tight text-ink sm:text-4xl md:text-5xl xl:text-[3.25rem]"
          >
            Your Personal <br className="hidden sm:inline" />
            <span className="text-[#5543D1]">AI Beauty Assistant</span>
          </h1>

          <p className="max-w-md text-sm leading-relaxed text-muted sm:text-base">
            Get to know your skin. Discover the right products. Build a routine that works for you — with the power of
            AI, expert insights, and trusted beauty brands.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <ButtonLink
              href={AI_ANALYSIS_HREF}
              size="lg"
              className="rounded-full bg-brand-600 px-6.5 py-3 text-sm font-bold text-white shadow-soft transition-all hover:bg-brand-700 hover:shadow-lift"
            >
              Start Your Beauty Journey
              <ArrowRight aria-hidden="true" className="size-4" />
            </ButtonLink>
            <ButtonLink
              href={SKIN_QUIZ_HREF}
              size="lg"
              variant="outline"
              className="rounded-full border-line bg-white/90 px-6.5 py-3 text-sm font-bold text-ink shadow-xs transition-all hover:bg-white"
            >
              Take a Skin Quiz
            </ButtonLink>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <span aria-hidden="true" className="flex -space-x-2">
              {HOME_MEDIA.avatars.map((src) => (
                <span key={src} className="relative size-8.5 overflow-hidden rounded-full ring-2 ring-white">
                  <CatalogImage src={src} alt="" sizes="36px" />
                </span>
              ))}
            </span>
            <div className="flex flex-col text-xs sm:text-sm">
              <span className="font-bold text-ink">Join 50K+ happy customers</span>
              <span className="flex items-center gap-0.5 pt-0.5 text-rating" aria-label="5 out of 5 stars">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Star key={i} aria-hidden="true" className="size-3.5 fill-rating text-rating" />
                ))}
              </span>
            </div>
          </div>
        </div>

        {/* Center Column: Cutout Model + Floating "AI Skin Scan" Pill */}
        <div className="relative flex flex-col items-center justify-end self-end max-lg:mx-auto max-lg:max-w-sm">
          <div className="relative w-full max-w-[420px] lg:max-w-[440px] xl:max-w-[480px]">
            <Image
              src="/images/hero-girl.png"
              alt="ORÈ CARE AI Beauty assistant model"
              width={1122}
              height={1402}
              priority
              className="pointer-events-none select-none h-auto w-full object-contain object-bottom drop-shadow-[0_12px_28px_rgba(36,29,94,0.06)] rounded-br-[150px]"
            />

            {/* Floating "AI Skin Scan" Pill Button placed right under chin / collar */}
            <div className="absolute bottom-[20%] left-1/2 z-20 -translate-x-1/2">
              <ButtonLink
                href={AI_ANALYSIS_HREF}
                className="group inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/90 bg-white/95 px-5 py-2.5 text-xs font-bold tracking-[0.14em] text-brand-600 uppercase shadow-float backdrop-blur-md transition-all hover:scale-105 hover:bg-white active:scale-95"
              >
                <Sparkles
                  aria-hidden="true"
                  className="size-4 text-brand-600 transition-transform group-hover:rotate-12"
                />
                AI Skin Scan
              </ButtonLink>
            </div>
          </div>
        </div>

        {/* Right Column: Floating Order Status Card + 4 Feature Badges */}
        <div className="flex animate-fade-up flex-col gap-4 self-center py-6 lg:py-10 [animation-delay:150ms]">
          {/* Order Status Widget */}
          <div className="relative rounded-2xl border border-white/80 bg-white/95 p-4 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
            <span
              aria-hidden="true"
              className="absolute top-4 right-4 size-2 rounded-full bg-brand-600 ring-4 ring-brand-100"
            />
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
                <Truck aria-hidden="true" className="size-5" />
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 pr-3">
                <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  Your order is on the way! 🚚
                </p>
                <p className="text-xs leading-snug text-muted">
                  Order #7AJ-302582177 is out for delivery now and will be with you shortly.
                </p>
                <p className="mt-0.5 text-[0.6875rem] font-medium text-subtle">15 minutes ago</p>
              </div>
            </div>
          </div>

          {/* 4 Feature Items */}
          <ul className="flex flex-col gap-3.5 pt-1">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-center gap-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white text-brand-600 shadow-xs backdrop-blur-sm">
                  <Icon aria-hidden="true" className="size-4.5" />
                </span>
                <span className="flex flex-col">
                  <span className="text-sm font-bold text-ink">{title}</span>
                  <span className="text-xs text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

import { BadgeCheck, LockKeyhole, ShieldCheck, Sparkles, Star } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { Breadcrumbs, type Crumb } from "@/features/catalog/components/breadcrumbs";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { HOME_MEDIA } from "@/features/home/lib/home-media";
import { cn } from "@/lib/utils";

interface PageIntroProps {
  breadcrumbs: Crumb[];
  /** `null` while the entity loads: a placeholder of the same height keeps the layout still. */
  title: ReactNode | null;
  overline?: string;
  description?: ReactNode;
  aside?: ReactNode;
  className?: string;
  showTrustStrip?: boolean;
}

function DefaultAside() {
  return (
    <div className="relative rounded-3xl border border-white/80 bg-white/90 p-5 sm:p-6 shadow-soft backdrop-blur-md transition-transform hover:-translate-y-0.5">
      <div className="flex items-center justify-between border-b border-line/60 pb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-full bg-brand-100/80 text-brand-600">
            <Sparkles className="size-4.5" />
          </div>
          <div>
            <p className="text-sm font-bold text-ink">The ORÈ CARE Standard</p>
            <p className="text-xs text-muted">Curated, genuine beauty</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[0.6875rem] font-bold text-emerald-700">
          <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Official Store
        </span>
      </div>

      <ul className="flex flex-col gap-3 pt-3.5">
        <li className="flex items-center gap-3">
          <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
            <BadgeCheck className="size-4" />
          </span>
          <div className="flex flex-col">
            <span className="text-xs sm:text-sm font-bold text-ink">100% Authentic Brands</span>
            <span className="text-[0.6875rem] sm:text-xs text-muted">Direct from official laboratories</span>
          </div>
        </li>
        <li className="flex items-center gap-3">
          <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
            <ShieldCheck className="size-4" />
          </span>
          <div className="flex flex-col">
            <span className="text-xs sm:text-sm font-bold text-ink">Dermatologist Tested</span>
            <span className="text-[0.6875rem] sm:text-xs text-muted">Targeted, clinically verified results</span>
          </div>
        </li>
        <li className="flex items-center gap-3">
          <span className="flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-lavender text-brand-600">
            <LockKeyhole className="size-4" />
          </span>
          <div className="flex flex-col">
            <span className="text-xs sm:text-sm font-bold text-ink">Fast Delivery & COD</span>
            <span className="text-[0.6875rem] sm:text-xs text-muted">Dispatched in climate-safe packaging</span>
          </div>
        </li>
      </ul>
    </div>
  );
}

/** Professional luxury page hero shared by internal catalog & account screens. */
export function PageIntro({
  breadcrumbs,
  title,
  overline,
  description,
  aside,
  className,
  showTrustStrip = true,
}: PageIntroProps) {
  return (
    <section className={cn("relative w-full overflow-hidden bg-[#F2EEFD] border-b border-brand-200/40", className)}>
      {/* Background with abstract pastel purple waves and circles from HomeHero */}
      <Image
        src="/images/hero-bg.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        className="pointer-events-none select-none object-cover object-center opacity-90"
        quality={90}
      />

      {/* Ambient gradient glow orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 size-80 rounded-full bg-brand-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-1/4 size-72 rounded-full bg-violet-accent/15 blur-2xl"
      />

      <div className="container-page relative z-10 flex flex-col gap-5 py-7 sm:py-10 lg:py-12">
        {/* Breadcrumbs in a subtle glass chip */}
        <div className="inline-flex w-fit items-center rounded-full border border-white/80 bg-white/70 px-3.5 py-1.5 shadow-xs backdrop-blur-md">
          <Breadcrumbs items={breadcrumbs} />
        </div>

        {/* 2-Column Hero Grid: Left Content + Right Visual / Aside */}
        <div className="grid items-center gap-6 lg:grid-cols-[1.3fr_1fr] xl:grid-cols-[1.4fr_1fr] xl:gap-10">
          {/* Left Column */}
          <div className="flex animate-fade-up flex-col gap-3.5 sm:gap-4.5">
            {overline ? (
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-brand-200/80 bg-white/90 px-3.5 py-1 text-xs font-bold tracking-[0.16em] text-brand-600 uppercase shadow-xs backdrop-blur-md">
                <span className="size-1.5 rounded-full bg-brand-600 animate-pulse" />
                {overline}
              </div>
            ) : null}

            {title === null ? (
              <Skeleton className="h-10 w-72 max-w-full sm:h-12 lg:h-14" />
            ) : (
              <h1 className="font-display text-3xl font-extrabold leading-[1.12] tracking-tight text-ink sm:text-4xl md:text-5xl xl:text-[3.15rem]">
                {title}
              </h1>
            )}

            {description ? (
              <div className="max-w-xl text-sm leading-relaxed text-muted sm:text-base">
                {description}
              </div>
            ) : null}

            {/* Social Proof & Quality Guarantee Strip */}
            {showTrustStrip ? (
              <div className="flex flex-wrap items-center gap-4 pt-1 sm:pt-2">
                <div className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="flex -space-x-2">
                    {HOME_MEDIA.avatars.map((src) => (
                      <span key={src} className="relative size-7 overflow-hidden rounded-full ring-2 ring-white">
                        <CatalogImage src={src} alt="" sizes="28px" />
                      </span>
                    ))}
                  </span>
                  <div className="flex flex-col text-xs">
                    <span className="font-bold text-ink">50K+ Happy Customers</span>
                    <span className="flex items-center gap-0.5 text-rating">
                      {[0, 1, 2, 3, 4].map((i) => (
                        <Star key={i} aria-hidden="true" className="size-3 fill-rating text-rating" />
                      ))}
                      <span className="ml-1 text-[0.6875rem] font-semibold text-muted">4.9 / 5</span>
                    </span>
                  </div>
                </div>

                <span className="hidden h-6 w-px bg-line/80 sm:block" />

                <div className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
                  <span className="flex size-7 items-center justify-center rounded-full bg-white text-brand-600 shadow-xs">
                    <ShieldCheck className="size-4" />
                  </span>
                  <span>100% Authentic Products</span>
                </div>
              </div>
            ) : null}
          </div>

          {/* Right Column / Aside */}
          <div className="relative flex flex-col justify-center">
            {aside ?? <DefaultAside />}
          </div>
        </div>
      </div>
    </section>
  );
}

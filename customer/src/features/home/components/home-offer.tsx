"use client";

import { ArrowRight, BadgeCheck, Lock, PackageCheck } from "lucide-react";

import { ButtonLink } from "@/components/ui/button";
import { useProducts } from "@/features/catalog/hooks/use-catalog";
import { searchHref } from "@/features/catalog/lib/catalog-routes";
import { bestDiscount, HOME_SPOTLIGHT_QUERY } from "@/features/home/lib/home-products";

const PROMISES = [
  { icon: BadgeCheck, title: "Verified Brands", text: "100% authentic products" },
  { icon: PackageCheck, title: "Original Products", text: "Sourced from trusted partners" },
  { icon: Lock, title: "Secure Shopping", text: "Your data is safe with us" },
];

/** Seasonal banner plus the store's trust promises. The saving shown is the deepest live discount. */
export function HomeOffer() {
  const spotlight = useProducts(HOME_SPOTLIGHT_QUERY);
  const discount = spotlight.data ? bestDiscount(spotlight.data.items) : null;

  return (
    <section id="offers" aria-labelledby="home-offer" className="container-page grid scroll-mt-24 gap-5 lg:grid-cols-[1fr_20rem]">
      {/* Main Promo Banner with background image and text overlay */}
      <div
        className="relative isolate overflow-hidden rounded-panel border border-brand-200/60 bg-lavender shadow-soft"
        style={{
          backgroundImage: "url('/images/offer_bg.png')",
          backgroundSize: "cover",
          backgroundPosition: "right center",
          backgroundRepeat: "no-repeat",
        }}
      >
        {/* Soft wash overlay from the left so the headline & description have 100% contrast & readability */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-r from-[#FAF6FE] via-[#FAF6FE]/95 via-35% to-transparent sm:via-48% md:via-52% lg:via-46%"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-16 z-0 size-80 rounded-full bg-violet-accent/15 blur-3xl"
        />

        {/* Content Area */}
        <div className="relative z-10 grid min-h-[290px] sm:min-h-[320px] lg:min-h-[340px] sm:grid-cols-[1.2fr_0.8fr]">
          <div className="flex flex-col justify-center gap-3.5 p-6 sm:p-9 lg:p-11 max-w-lg">
            <h2 id="home-offer" className="text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-3xl lg:text-4xl">
              The <span className="text-brand-gradient">Science of</span>
              <br />
              Natural Beauty
            </h2>
            <p className="max-w-sm text-xs leading-relaxed text-muted sm:text-sm lg:text-[0.9375rem]">
              Clean ingredients. Real results.
              {discount ? ` Up to ${discount}% OFF on selected skincare.` : " Dermatologist-trusted skincare, curated for you."}
            </p>
            <div className="pt-1">
              <ButtonLink
                href={searchHref({ sort: "popularity" })}
                className="w-fit rounded-full px-6 py-2.5 text-xs sm:text-sm font-bold shadow-soft transition-all hover:shadow-lift"
              >
                Shop the Collection
                <ArrowRight aria-hidden="true" className="size-4" />
              </ButtonLink>
            </div>
          </div>

          <div className="relative min-h-24 sm:min-h-full pointer-events-none" />
        </div>

        {/* Discount Circle Badge positioned on the top right above products */}
        {discount ? (
          <span className="pointer-events-auto absolute top-4 right-4 sm:top-6 sm:right-7 lg:top-7 lg:right-9 z-20 flex size-20 sm:size-22 -rotate-3 flex-col items-center justify-center rounded-full bg-brand-gradient text-center text-white shadow-glow ring-2 ring-white/90">
            <span className="text-[0.625rem] font-bold tracking-[0.14em] uppercase text-white/90">Up to</span>
            <span className="text-2xl font-black leading-none text-white sm:text-[1.625rem]">{discount}%</span>
            <span className="text-[0.625rem] font-bold tracking-[0.14em] uppercase text-white/90">Off</span>
          </span>
        ) : null}
      </div>

      {/* Trust Promises */}
      <ul className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
        {PROMISES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex items-center gap-4 rounded-card border border-line bg-surface p-5 shadow-soft">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-lavender text-brand-600">
              <Icon aria-hidden="true" className="size-5.5" />
            </span>
            <span className="flex flex-col gap-0.5">
              <span className="text-[0.9375rem] font-bold text-ink">{title}</span>
              <span className="text-xs text-muted">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

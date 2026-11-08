"use client";

import { ArrowRight, ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import Image from "next/image";
import {
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import { ButtonLink, buttonVariants } from "@/components/ui/button";
import { HIGHLIGHT_ICONS, headingLines, isExternalLink } from "@/features/home/lib/home-banners";
import { cn } from "@/lib/utils";
import type { HomeBanner } from "@/types/banner";

const SWIPE_THRESHOLD_PX = 48;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Autoplay would race through slides when animations are shortened, so it stays off then. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION_QUERY);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    () => false,
  );
}

function usePageHidden(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
    () => document.visibilityState === "hidden",
    () => false,
  );
}

/** Staggered entrance for the active slide's content; restarts every time the slide comes back. */
function reveal(active: boolean, step: number): { className?: string; style?: CSSProperties } {
  return active ? { className: "animate-hero-reveal", style: { animationDelay: `${120 + step * 90}ms` } } : {};
}

function HeroCta({ href, label, primary }: { href: string; label: string; primary: boolean }) {
  const className = cn(
    "rounded-full px-5 text-sm font-bold sm:px-6.5",
    primary
      ? "bg-brand-600 text-white shadow-soft hover:bg-brand-700 hover:shadow-lift"
      : "border-line bg-white/90 text-ink shadow-xs hover:bg-white max-sm:hidden",
  );
  const content = (
    <>
      {label}
      {primary ? <ArrowRight aria-hidden="true" className="size-4" /> : null}
    </>
  );
  if (isExternalLink(href)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: primary ? "solid" : "outline", size: "md" }), className)}>
        {content}
      </a>
    );
  }
  return (
    <ButtonLink href={href} variant={primary ? "solid" : "outline"} size="md" className={className}>
      {content}
    </ButtonLink>
  );
}

function HeroSlide({ slide, index, total, active }: { slide: HomeBanner; index: number; total: number; active: boolean }) {
  const lines = headingLines(slide.heading);
  const highlighted = lines.length > 1 ? lines.at(-1) : undefined;
  const plainLines = highlighted ? lines.slice(0, -1) : lines;
  const hasImage = Boolean(slide.imageUrl);
  const hasHighlights = slide.highlights.length > 0;
  const HeadingTag = index === 0 ? "h1" : "h2";
  const remoteImage = slide.imageUrl ? isExternalLink(slide.imageUrl) : false;

  const ctas: ReactNode[] = [];
  if (slide.ctaLabel && slide.ctaUrl) ctas.push(<HeroCta key="primary" href={slide.ctaUrl} label={slide.ctaLabel} primary />);
  if (slide.secondaryCtaLabel && slide.secondaryCtaUrl) {
    ctas.push(<HeroCta key="secondary" href={slide.secondaryCtaUrl} label={slide.secondaryCtaLabel} primary={ctas.length === 0} />);
  }

  let step = 0;
  const nextReveal = (shown: boolean) => (shown ? reveal(active, step++) : {});
  const subheadingMotion = nextReveal(Boolean(slide.subheading));
  const headingMotion = nextReveal(lines.length > 0);
  const descriptionMotion = nextReveal(Boolean(slide.description));
  const ctaMotion = nextReveal(ctas.length > 0);

  return (
    <div
      role="group"
      aria-roledescription="slide"
      aria-label={`${index + 1} of ${total}`}
      aria-hidden={!active}
      inert={!active}
      className={cn(
        "absolute inset-0 grid gap-3 transition-[opacity,visibility] duration-[900ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
        active ? "visible z-10 opacity-100" : "invisible z-0 opacity-0",
        hasImage ? "grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" : "grid-cols-1",
        hasImage && hasHighlights && "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.85fr)] lg:gap-6",
        hasImage && !hasHighlights && "lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-8",
        !hasImage && hasHighlights && "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.85fr)] lg:gap-10",
      )}
    >
      <div className="flex min-w-0 flex-col justify-center gap-2.5 pt-4 pb-12 sm:gap-4 sm:pb-14 lg:pt-6 lg:pb-16 lg-short:gap-2.5 lg-short:pt-3 lg-short:pb-12">
        {slide.subheading ? (
          <span
            style={subheadingMotion.style}
            className={cn("text-[0.6875rem] font-bold tracking-[0.18em] text-brand-600 uppercase sm:text-xs", subheadingMotion.className)}
          >
            {slide.subheading}
          </span>
        ) : null}

        {lines.length > 0 ? (
          <HeadingTag
            style={headingMotion.style}
            className={cn(
              "text-[1.625rem] leading-[1.12] font-extrabold tracking-tight text-ink sm:text-4xl lg:text-[2.5rem] xl:text-[2.85rem] lg-short:text-[2.125rem]",
              headingMotion.className,
            )}
          >
            {plainLines.map((line, lineIndex) => (
              <span key={lineIndex} className="block">
                {line}
              </span>
            ))}
            {highlighted ? <span className="block text-brand-600">{highlighted}</span> : null}
          </HeadingTag>
        ) : null}

        {slide.description ? (
          <p
            style={descriptionMotion.style}
            className={cn(
              "line-clamp-2 max-w-md text-[0.8125rem] leading-relaxed text-muted sm:line-clamp-3 sm:text-sm lg:text-[0.9375rem] lg-short:line-clamp-2",
              descriptionMotion.className,
            )}
          >
            {slide.description}
          </p>
        ) : null}

        {ctas.length > 0 ? (
          <div style={ctaMotion.style} className={cn("flex flex-wrap items-center gap-3 pt-1", ctaMotion.className)}>
            {ctas}
          </div>
        ) : null}
      </div>

      {hasImage ? (
        <div className="relative min-w-0 self-stretch">
          <span
            aria-hidden="true"
            className={cn(
              "absolute bottom-[6%] left-1/2 aspect-square w-[88%] max-w-[26rem] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgb(255_255_255/0.85)_0%,rgb(255_255_255/0)_70%)] transition-transform duration-[1400ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              active ? "scale-100" : "scale-75",
            )}
          />
          <div
            className={cn(
              "absolute inset-0 transition-[opacity,transform] duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)]",
              active ? "translate-x-0 scale-100 opacity-100" : "translate-x-8 scale-[1.04] opacity-0",
            )}
          >
            <Image
              src={slide.imageUrl as string}
              alt={lines.join(" ") || slide.subheading || ""}
              fill
              priority={index === 0}
              unoptimized={remoteImage}
              sizes="(min-width: 1024px) 34vw, 45vw"
              className="pointer-events-none object-contain object-bottom drop-shadow-[0_12px_28px_rgba(36,29,94,0.08)] select-none"
            />
          </div>
        </div>
      ) : null}

      {hasHighlights ? (
        <ul className="hidden min-w-0 flex-col justify-center gap-3.5 pb-12 lg:flex lg-short:gap-2">
          {slide.highlights.map((item, itemIndex) => {
            const Icon = item.icon ? HIGHLIGHT_ICONS[item.icon] : Sparkles;
            const motion = reveal(active, 2 + itemIndex);
            return (
              <li key={`${item.title}-${itemIndex}`} style={motion.style} className={cn("flex items-center gap-3.5", motion.className)}>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-white/80 bg-white text-brand-600 shadow-xs">
                  <Icon aria-hidden="true" className="size-4.5" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-bold text-ink">{item.title}</span>
                  {item.text ? <span className="text-xs text-muted">{item.text}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Home hero carousel: slides cross-fade while their content rises into place. Autoplay pauses on
 * hover, focus and hidden tabs; swipe, arrow keys and the progress bars move between slides.
 */
export function HeroSlider({ slides }: { slides: HomeBanner[] }) {
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const pageHidden = usePageHidden();
  const touchStartX = useRef<number | null>(null);

  const count = slides.length;
  const multiple = count > 1;
  const autoplay = multiple && !reducedMotion;
  const paused = hovered || focused || pageHidden;
  const current = Math.min(active, count - 1);

  const go = useCallback((index: number) => setActive(((index % count) + count) % count), [count]);
  const next = useCallback(() => go(current + 1), [go, current]);
  const previous = useCallback(() => go(current - 1), [go, current]);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured"
      className="relative w-full overflow-hidden bg-[#F2EEFD]"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onKeyDown={(event) => {
        if (!multiple) return;
        if (event.key === "ArrowRight") next();
        else if (event.key === "ArrowLeft") previous();
      }}
    >
      <Image
        src="/images/hero-bg.webp"
        alt=""
        fill
        priority
        sizes="100vw"
        quality={90}
        className="pointer-events-none object-cover object-center select-none"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 size-[36rem] -translate-y-1/2 rounded-full bg-violet-accent/10 blur-3xl transition-[left] duration-[1600ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ left: `${multiple ? 10 + (current / (count - 1)) * 45 : 30}%` }}
      />

      <div className="container-page relative z-10">
        <div
          aria-live={autoplay && !paused ? "off" : "polite"}
          className="relative h-[21rem] sm:h-[24rem] lg:h-[clamp(17.5rem,calc(100svh-24.5rem),32rem)]"
          onTouchStart={(event) => {
            touchStartX.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            const start = touchStartX.current;
            const end = event.changedTouches[0]?.clientX;
            touchStartX.current = null;
            if (!multiple || start === null || end === undefined) return;
            const distance = end - start;
            if (Math.abs(distance) < SWIPE_THRESHOLD_PX) return;
            if (distance < 0) next();
            else previous();
          }}
        >
          {slides.map((slide, index) => (
            <HeroSlide key={slide.id} slide={slide} index={index} total={count} active={index === current} />
          ))}
        </div>

        {multiple ? (
          <div className="absolute inset-x-5 bottom-4 z-20 flex items-center justify-between gap-4 md:inset-x-8 xl:inset-x-10">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-ink tabular-nums">
                {String(current + 1).padStart(2, "0")}
                <span className="font-medium text-muted"> / {String(count).padStart(2, "0")}</span>
              </span>
              <div className="flex items-center gap-1.5">
                {slides.map((slide, index) => (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => go(index)}
                    aria-label={`Show slide ${index + 1}`}
                    aria-current={index === current ? "true" : undefined}
                    className="group flex h-8 items-center"
                  >
                    <span
                      className={cn(
                        "relative block h-[3px] overflow-hidden rounded-full bg-brand-900/15 transition-[width] duration-500",
                        index === current ? "w-10 sm:w-14" : "w-5 group-hover:w-7 sm:w-7",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute inset-0 origin-left rounded-full bg-brand-600",
                          index === current
                            ? autoplay
                              ? "animate-hero-progress"
                              : "scale-x-100"
                            : "scale-x-0",
                        )}
                        style={index === current && autoplay ? { animationPlayState: paused ? "paused" : "running" } : undefined}
                        onAnimationEnd={(event) => {
                          if (event.animationName === "hero-progress") next();
                        }}
                      />
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="hidden items-center gap-2 sm:flex">
              <button
                type="button"
                onClick={previous}
                aria-label="Previous slide"
                className="flex size-10 items-center justify-center rounded-full border border-white/80 bg-white/80 text-brand-700 shadow-soft backdrop-blur-md transition-all hover:-translate-x-0.5 hover:bg-white"
              >
                <ChevronLeft aria-hidden="true" className="size-4.5" />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next slide"
                className="flex size-10 items-center justify-center rounded-full border border-white/80 bg-white/80 text-brand-700 shadow-soft backdrop-blur-md transition-all hover:translate-x-0.5 hover:bg-white"
              >
                <ChevronRight aria-hidden="true" className="size-4.5" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

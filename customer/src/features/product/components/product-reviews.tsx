"use client";

import { BadgeCheck, ChevronLeft, ChevronRight, MessageSquareQuote, Pause, Play, Quote, Star } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useProductReviews } from "@/features/product/hooks/use-product-reviews";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ProductDetail } from "@/types/catalog";
import type { ProductReview } from "@/types/review";

/** Long enough to read a short review (WCAG 2.2.2 still gets a pause button). */
export const REVIEWS_AUTOPLAY_MS = 5_000;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia?.(REDUCED_MOTION);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
    () => false,
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]![0], parts.at(-1)![0]] : [parts[0]?.[0]];
  return letters.join("").toUpperCase() || "?";
}

const reviewDate = new Intl.DateTimeFormat("en", { month: "short", year: "numeric" });

/** Customer reviews under "About this product": the newest published reviews in a swipeable carousel. */
export function ProductReviews({ product }: { product: ProductDetail }) {
  const reviews = useProductReviews(product.id);
  const items = reviews.data?.items ?? [];
  const total = reviews.data?.pagination.total ?? product.ratingCount;

  return (
    <section aria-labelledby="product-reviews" className="flex flex-col gap-6 sm:gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-bold tracking-[0.16em] text-brand-600 uppercase">Customer reviews</p>
          <h2 id="product-reviews" className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            What customers say
          </h2>
        </div>
        {product.ratingCount > 0 ? (
          <div className="flex items-center gap-3 rounded-full border border-brand-200/70 bg-lavender/70 py-2 pr-5 pl-2">
            <span className="flex size-10 items-center justify-center rounded-full bg-brand-gradient text-white shadow-glow">
              <Star aria-hidden="true" className="size-4.5 fill-current" />
            </span>
            <p className="flex flex-col leading-tight">
              <span className="text-lg font-black text-ink">
                {product.ratingAvg.toFixed(1)}
                <span className="text-sm font-semibold text-muted">/5</span>
              </span>
              <span className="text-xs font-medium text-muted">Based on {formatCount(total, "review")}</span>
            </p>
          </div>
        ) : null}
      </div>

      {reviews.isPending ? (
        <ReviewsSkeleton />
      ) : reviews.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-5 text-sm text-muted shadow-soft">
          We couldn&apos;t load the reviews right now.
          <button
            type="button"
            onClick={() => void reviews.refetch()}
            className="rounded-full border border-brand-200 px-4 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-lavender"
          >
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card border border-dashed border-brand-200 bg-lavender/40 px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-surface text-brand-600 shadow-soft">
            <MessageSquareQuote aria-hidden="true" className="size-5.5" />
          </span>
          <p className="font-bold text-ink">No reviews yet</p>
          <p className="max-w-sm text-sm text-muted">
            Bought this product? Rate your delivered order and your review will appear here.
          </p>
        </div>
      ) : (
        <ReviewsCarousel reviews={items} />
      )}
    </section>
  );
}

function ReviewsCarousel({ reviews }: { reviews: ProductReview[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const [active, setActive] = useState(0);
  const [lastIndex, setLastIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const reducedMotion = usePrefersReducedMotion();

  const stepOf = (track: HTMLDivElement): number => {
    const first = track.firstElementChild as HTMLElement | null;
    if (!first) return 0;
    return first.offsetWidth + (Number.parseFloat(getComputedStyle(track).columnGap) || 0);
  };

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const step = stepOf(track);
    if (step <= 0) return;
    setLastIndex(Math.max(0, Math.round((track.scrollWidth - track.clientWidth) / step)));
    setActive(Math.round(track.scrollLeft / step));
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(track);
    return () => {
      cancelAnimationFrame(frame);
      track.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [measure, reviews.length]);

  const goTo = useCallback(
    (index: number) => {
      const track = trackRef.current;
      if (!track) return;
      const target = index > lastIndex ? 0 : index < 0 ? lastIndex : index;
      track.scrollTo({ left: target * stepOf(track), behavior: reducedMotion ? "auto" : "smooth" });
      setActive(target);
    },
    [lastIndex, reducedMotion],
  );

  // Restarts on every slide change, so a manual swipe gets a full interval before the next move.
  const autoplay = !paused && !holding && !reducedMotion && lastIndex > 0;
  useEffect(() => {
    if (!autoplay) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") goTo(active + 1);
    }, REVIEWS_AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [active, autoplay, goTo]);

  // Touch swipes scroll natively with snap points; a mouse drags the track the same way.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    setHolding(true);
    const track = trackRef.current;
    if (event.pointerType !== "mouse" || !track) return;
    drag.current = { x: event.clientX, left: track.scrollLeft, moved: false };
    track.style.scrollSnapType = "none";
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!drag.current || !track) return;
    const delta = event.clientX - drag.current.x;
    if (Math.abs(delta) > 4 && !drag.current.moved) {
      drag.current.moved = true;
      track.setPointerCapture(event.pointerId);
    }
    track.scrollLeft = drag.current.left - delta;
  };
  const onPointerEnd = () => {
    setHolding(false);
    const track = trackRef.current;
    if (!drag.current || !track) return;
    const step = stepOf(track);
    drag.current = null;
    track.style.scrollSnapType = "";
    if (step > 0) goTo(Math.round(track.scrollLeft / step));
  };

  const arrowClass =
    "flex size-11 items-center justify-center rounded-full border border-brand-200/80 bg-surface text-brand-700 shadow-soft transition-all hover:-translate-y-0.5 hover:border-brand-400 hover:bg-brand-gradient hover:text-white hover:shadow-glow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Customer reviews"
      className="flex flex-col gap-5"
      onMouseEnter={() => setHolding(true)}
      onMouseLeave={() => setHolding(false)}
      onFocus={() => setHolding(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHolding(false);
      }}
    >
      <div className="relative">
        <div
          ref={trackRef}
          aria-live={autoplay ? "off" : "polite"}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          className="-mx-1 flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-contain px-1 pt-1 pb-4 select-none [scrollbar-width:none] md:cursor-grab md:active:cursor-grabbing [&::-webkit-scrollbar]:hidden"
        >
          {reviews.map((review, index) => (
            <ReviewCard key={`${review.reviewerName}-${review.createdAt}-${index}`} review={review} index={index} total={reviews.length} />
          ))}
        </div>
      </div>

      {lastIndex > 0 ? (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1.5" role="group" aria-label="Choose a review">
            {Array.from({ length: lastIndex + 1 }, (_, index) => (
              <button
                key={index}
                type="button"
                aria-label={`Show review ${index + 1}`}
                aria-current={index === active ? "true" : undefined}
                onClick={() => goTo(index)}
                className={cn(
                  "h-2 rounded-full transition-all duration-300",
                  index === active ? "w-7 bg-brand-gradient" : "w-2 bg-brand-200 hover:bg-brand-300",
                )}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {reducedMotion ? null : (
              <button
                type="button"
                onClick={() => setPaused((value) => !value)}
                aria-label={paused ? "Play reviews" : "Pause reviews"}
                className="flex size-9 items-center justify-center rounded-full text-brand-700 transition-colors hover:bg-lavender"
              >
                {paused ? <Play aria-hidden="true" className="size-4" /> : <Pause aria-hidden="true" className="size-4" />}
              </button>
            )}
            <button type="button" aria-label="Previous review" onClick={() => goTo(active - 1)} className={arrowClass}>
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button type="button" aria-label="Next review" onClick={() => goTo(active + 1)} className={arrowClass}>
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ReviewCard({ review, index, total }: { review: ProductReview; index: number; total: number }) {
  return (
    <div
      role="group"
      aria-roledescription="slide"
      aria-label={`Review ${index + 1} of ${total}, by ${review.reviewerName}`}
      className="group relative flex w-full shrink-0 snap-start flex-col gap-4 overflow-hidden rounded-[24px] border border-white/80 bg-white/95 p-6 shadow-[0_4px_20px_rgba(36,29,94,0.06)] transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-lift sm:w-[calc((100%-1.25rem)/2)] lg:w-[calc((100%-2.5rem)/3)]"
    >
      <span aria-hidden="true" className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full bg-brand-100/60 blur-2xl" />
      <Quote aria-hidden="true" className="absolute top-5 right-5 size-9 fill-brand-100 text-brand-100 transition-colors group-hover:fill-brand-200 group-hover:text-brand-200" />

      <div className="relative flex items-center gap-3.5">
        <span
          aria-hidden="true"
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-sm font-extrabold tracking-wide text-white shadow-glow ring-4 ring-lavender"
        >
          {initials(review.reviewerName)}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="truncate text-[0.9375rem] font-extrabold text-ink">{review.reviewerName}</h3>
          <p className="text-xs font-medium text-muted">
            <time dateTime={review.createdAt}>{reviewDate.format(new Date(review.createdAt))}</time>
          </p>
        </div>
      </div>

      <div className="relative flex items-center gap-0.5" role="img" aria-label={`Rated ${review.rating} out of 5`}>
        {Array.from({ length: 5 }, (_, star) => (
          <Star
            key={star}
            aria-hidden="true"
            className={cn("size-4", star < review.rating ? "fill-rating text-rating" : "fill-line text-line")}
          />
        ))}
      </div>

      <p className="relative line-clamp-5 flex-1 text-sm leading-relaxed text-ink-soft">
        {review.comment ? `“${review.comment}”` : <span className="text-muted italic">Rated without a written review.</span>}
      </p>

      {review.isVerifiedPurchase ? (
        <span className="relative inline-flex w-fit items-center gap-1.5 rounded-full bg-lavender px-3 py-1 text-xs font-semibold text-brand-700">
          <BadgeCheck aria-hidden="true" className="size-3.5" />
          Verified purchase
        </span>
      ) : null}
    </div>
  );
}

function ReviewsSkeleton() {
  return (
    <div role="status" aria-label="Loading reviews" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className={cn("flex flex-col gap-4 rounded-[24px] border border-line bg-surface p-6", index > 0 && "max-sm:hidden", index > 1 && "max-lg:hidden")}>
          <div className="flex items-center gap-3.5">
            <Skeleton className="size-12 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-5/6" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      ))}
    </div>
  );
}

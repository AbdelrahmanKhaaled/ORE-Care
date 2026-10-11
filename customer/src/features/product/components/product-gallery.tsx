"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { CatalogImage } from "@/features/catalog/components/catalog-image";
import { cn } from "@/lib/utils";
import type { ProductImage } from "@/types/catalog";

const SWIPE_THRESHOLD_PX = 40;
const COVER_SIZES = "(min-width: 1280px) 640px, (min-width: 1024px) 52vw, 100vw";

interface ProductGalleryProps {
  images: ProductImage[];
  productName: string;
  /** Overlaid on the cover, like the heart on the app's Details screen. */
  overlay?: ReactNode;
  badges?: ReactNode;
}

/** Cover image with dot indicator and thumbnails. Arrow keys, swipes and the thumbnails all move between images. */
export function ProductGallery({ images, productName, overlay, badges }: ProductGalleryProps) {
  const [active, setActive] = useState(0);
  const touchStart = useRef<number | null>(null);
  const count = images.length;
  const current = images[active] ?? images[0];

  const altFor = (image: ProductImage | undefined, index: number) =>
    image?.altText?.trim() || (count > 1 ? `${productName}, image ${index + 1} of ${count}` : productName);

  const go = (index: number) => {
    if (count === 0) return;
    setActive((index + count) % count);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count < 2) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      go(active + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(active - 1);
    }
  };

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <div
        role="group"
        aria-roledescription="carousel"
        aria-label={`${productName} images`}
        tabIndex={count > 1 ? 0 : undefined}
        onKeyDown={onKeyDown}
        onTouchStart={(event) => {
          touchStart.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const start = touchStart.current;
          const end = event.changedTouches[0]?.clientX;
          touchStart.current = null;
          if (start === null || end === undefined || Math.abs(end - start) < SWIPE_THRESHOLD_PX) return;
          go(end < start ? active + 1 : active - 1);
        }}
        className="group/gallery relative aspect-square overflow-hidden rounded-hero border border-line bg-lavender shadow-soft"
      >
        <CatalogImage key={current?.id ?? "empty"} src={current?.url} alt={altFor(current, active)} sizes={COVER_SIZES} eager className="animate-fade-in" />

        {badges ? <div className="absolute top-4 right-4 flex flex-col items-end gap-2 sm:top-5 sm:right-5">{badges}</div> : null}
        {overlay ? <div className="absolute top-4 left-4 sm:top-5 sm:left-5">{overlay}</div> : null}

        {count > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(active - 1)}
              aria-label="Previous image"
              className="absolute top-1/2 left-3 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-ink shadow-soft backdrop-blur-md transition-opacity hover:bg-white max-sm:hidden sm:opacity-0 sm:group-hover/gallery:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(active + 1)}
              aria-label="Next image"
              className="absolute top-1/2 right-3 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-ink shadow-soft backdrop-blur-md transition-opacity hover:bg-white max-sm:hidden sm:opacity-0 sm:group-hover/gallery:opacity-100 sm:focus-visible:opacity-100"
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
            <div aria-hidden="true" className="absolute inset-x-0 bottom-4 flex justify-center gap-1.5">
              {images.map((image, index) => (
                <span
                  key={image.id}
                  className={cn(
                    "h-2 rounded-full transition-[width,background-color] duration-300",
                    index === active ? "w-7 bg-brand-600" : "w-2 bg-white/90",
                  )}
                />
              ))}
            </div>
            <p className="sr-only" aria-live="polite">
              Image {active + 1} of {count}
            </p>
          </>
        ) : null}
      </div>

      {count > 1 ? (
        <ul aria-label="Choose an image" className="scrollbar-none flex gap-2.5 overflow-x-auto p-1 sm:gap-3">
          {images.map((image, index) => (
            <li key={image.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go(index)}
                aria-label={`Show image ${index + 1} of ${count}`}
                aria-current={index === active ? "true" : undefined}
                className={cn(
                  "relative block size-16 overflow-hidden rounded-sm border-2 bg-lavender transition-[border-color,opacity] sm:size-20",
                  index === active ? "border-brand-600" : "border-transparent opacity-75 hover:opacity-100",
                )}
              >
                <CatalogImage src={image.url} alt="" sizes="80px" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ProductGallerySkeleton() {
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <Skeleton className="aspect-square w-full rounded-hero" />
      <div className="flex gap-2.5 p-1 sm:gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="size-16 rounded-sm sm:size-20" />
        ))}
      </div>
    </div>
  );
}

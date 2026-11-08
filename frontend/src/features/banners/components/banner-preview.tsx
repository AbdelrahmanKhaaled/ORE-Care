"use client";

import * as React from "react";
import Image from "next/image";
import { ArrowRightIcon } from "lucide-react";
import { isValidImageUrl } from "@/lib/image-url";
import { cn } from "@/lib/utils";
import type { BannerHighlightIcon } from "@/types/admin";
import { bannerIcon } from "../lib/banner-icons";

export interface BannerPreviewData {
  subheading: string;
  heading: string;
  description: string;
  imageUrl: string;
  highlights: Array<{ title: string; text: string; icon: BannerHighlightIcon | "" }>;
  ctaLabel: string;
  secondaryCtaLabel: string;
}

/**
 * A scaled-down storefront slide (same layout rules as the customer `HeroSlider`): text on the left,
 * image in the middle, highlights on the right; the last heading line is highlighted.
 */
export function BannerPreview({ data, compact = false, className }: { data: BannerPreviewData; compact?: boolean; className?: string }) {
  const lines = data.heading
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const highlighted = lines.length > 1 ? lines.at(-1) : undefined;
  const plainLines = highlighted ? lines.slice(0, -1) : lines;
  const image = data.imageUrl && isValidImageUrl(data.imageUrl) ? data.imageUrl : null;
  const highlights = compact ? [] : data.highlights.filter((item) => item.title.trim());
  const isEmpty = !lines.length && !data.subheading && !data.description && !image;

  return (
    <div
      className={cn(
        "relative isolate overflow-hidden rounded-xl border border-[#E4DFFB] bg-[radial-gradient(60%_80%_at_15%_10%,rgb(139_92_246/0.14)_0%,transparent_70%),radial-gradient(50%_70%_at_85%_90%,rgb(85_67_209/0.12)_0%,transparent_70%)] bg-[#F4F1FE] dark:border-[#2a2450] dark:bg-[#1b1838]",
        className,
      )}
    >
      {isEmpty ? (
        <div className={cn("flex items-center justify-center text-center text-[11px] text-muted-foreground", compact ? "h-20" : "h-52")}>
          Add a heading, text or image to see the slide
        </div>
      ) : (
        <div
          className={cn(
            "grid items-stretch",
            compact ? "h-20 gap-2 px-3" : "h-52 gap-3 px-5",
            image && highlights.length ? "grid-cols-[1.2fr_1fr_0.9fr]" : image ? "grid-cols-[1.2fr_1fr]" : highlights.length ? "grid-cols-[1.5fr_0.9fr]" : "grid-cols-1",
          )}
        >
          <div className={cn("flex min-w-0 flex-col justify-center", compact ? "gap-0.5" : "gap-1.5")}>
            {data.subheading ? (
              <span className={cn("truncate font-bold uppercase tracking-[0.16em] text-[#5543D1]", compact ? "text-[6px]" : "text-[8px]")}>
                {data.subheading}
              </span>
            ) : null}
            {lines.length ? (
              <p className={cn("font-extrabold leading-[1.12] tracking-tight text-[#1F1D2B] dark:text-white", compact ? "line-clamp-2 text-[10px]" : "text-lg")}>
                {plainLines.map((line, index) => (
                  <span key={index} className="block truncate">
                    {line}
                  </span>
                ))}
                {highlighted ? <span className="block truncate text-[#5543D1] dark:text-[#A99BF5]">{highlighted}</span> : null}
              </p>
            ) : null}
            {!compact && data.description ? (
              <p className="line-clamp-2 text-[9px] leading-relaxed text-[#6E6B80] dark:text-slate-300">{data.description}</p>
            ) : null}
            {!compact && (data.ctaLabel || data.secondaryCtaLabel) ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.ctaLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#5543D1] px-2.5 py-1 text-[8px] font-bold text-white">
                    {data.ctaLabel}
                    <ArrowRightIcon className="size-2" aria-hidden="true" />
                  </span>
                ) : null}
                {data.secondaryCtaLabel ? (
                  <span className="inline-flex items-center rounded-full border border-[#ECEBF5] bg-white px-2.5 py-1 text-[8px] font-bold text-[#1F1D2B]">
                    {data.secondaryCtaLabel}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          {image ? (
            <div className="relative min-w-0">
              <Image src={image} alt="" fill unoptimized sizes="240px" className="object-contain object-bottom" />
            </div>
          ) : null}

          {highlights.length ? (
            <ul className="flex min-w-0 flex-col justify-center gap-1.5">
              {highlights.map((item, index) => {
                const Icon = bannerIcon(item.icon);
                return (
                  <li key={index} className="flex items-center gap-1.5">
                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-white text-[#5543D1] shadow-xs">
                      <Icon className="size-2.5" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[8px] font-bold text-[#1F1D2B] dark:text-white">{item.title}</span>
                      {item.text ? <span className="block truncate text-[7px] text-[#6E6B80] dark:text-slate-300">{item.text}</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}

"use client";

import { ImageOff, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { cn } from "@/lib/utils";

interface CatalogImageProps {
  src: string | null | undefined;
  alt: string;
  /** Responsive `sizes` hint for the slot the image fills. */
  sizes: string;
  className?: string;
  /** Above-the-fold images load eagerly; everything else is lazy. */
  eager?: boolean;
  fallbackIcon?: LucideIcon;
}

/**
 * Fills its (positioned, sized) parent. Catalog images are admin-entered URLs on any host, so they
 * bypass the optimizer instead of whitelisting unknown domains; a broken or missing URL falls back
 * to a lavender tile so the card never collapses.
 */
export function CatalogImage({ src, alt, sizes, className, eager = false, fallbackIcon: Icon = ImageOff }: CatalogImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <span
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        className="absolute inset-0 flex items-center justify-center bg-[radial-gradient(circle_at_30%_25%,var(--color-surface)_0%,var(--color-lavender-strong)_70%)] text-brand-300"
      >
        <Icon aria-hidden="true" strokeWidth={1.5} className="size-1/4 max-h-12 max-w-12" />
      </span>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      unoptimized
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      onError={() => setFailedSrc(src)}
      className={cn("object-cover", className)}
    />
  );
}

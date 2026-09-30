"use client";

import Image from "next/image";
import { useState } from "react";
import { PackageIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Product images come from arbitrary CDN hosts that are not in `images.remotePatterns`,
 * so they render unoptimized and lazily, with an icon tile when missing or broken.
 */
export function ProductThumbnail({ src, alt, className }: { src: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  return (
    <div
      className={cn(
        "relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/70 bg-gradient-to-br from-primary/5 to-[#8B5CF6]/10 text-primary",
        className
      )}
    >
      {showImage ? (
        <Image
          src={src as string}
          alt={alt}
          width={40}
          height={40}
          unoptimized
          loading="lazy"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <PackageIcon className="size-4.5" aria-hidden="true" />
      )}
    </div>
  );
}

"use client";

import * as React from "react";
import Image from "next/image";
import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isValidImageUrl } from "@/lib/image-url";

/**
 * Images come from the API's upload folder or older CDN links, neither of which is in `images.remotePatterns`,
 * so previews render unoptimized, with an icon tile when the URL is empty, invalid or broken.
 */
export function ImagePreview({
  src,
  alt,
  className,
  fit = "cover",
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fit?: "cover" | "contain";
}) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const showImage = Boolean(src) && isValidImageUrl(src as string) && failedSrc !== src;

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/70 bg-gradient-to-br from-primary/5 to-[#8B5CF6]/10 text-primary",
        className
      )}
    >
      {showImage ? (
        <Image
          src={src as string}
          alt={alt}
          fill
          sizes="320px"
          unoptimized
          onError={() => setFailedSrc(src as string)}
          className={fit === "contain" ? "object-contain p-1.5" : "object-cover"}
        />
      ) : (
        <ImageIcon className="size-5 opacity-70" aria-hidden="true" />
      )}
    </div>
  );
}

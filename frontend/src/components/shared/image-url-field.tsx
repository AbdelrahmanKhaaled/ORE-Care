"use client";

import * as React from "react";
import Image from "next/image";
import { ImageIcon, XIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isValidImageUrl } from "@/lib/image-url";
import { FormField, describedBy, fieldClass } from "./form-fields";

/**
 * Remote images come from arbitrary CDN hosts that are not in `images.remotePatterns`,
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

export function ImageUrlField({
  id,
  label,
  hint,
  error,
  value,
  onClear,
  inputProps,
  previewClassName = "size-20",
  fit,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  value: string;
  onClear: () => void;
  inputProps: React.InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> };
  previewClassName?: string;
  fit?: "cover" | "contain";
}) {
  return (
    <FormField id={id} label={label} hint={hint} error={error}>
      <div className="flex items-start gap-3">
        <ImagePreview src={value} alt={`${label} preview`} className={previewClassName} fit={fit} />
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <input
            {...inputProps}
            {...describedBy(id, error, hint)}
            type="url"
            inputMode="url"
            maxLength={500}
            placeholder="https://cdn.example.com/image.jpg"
            className={fieldClass}
          />
          {value ? (
            <button
              type="button"
              onClick={onClear}
              aria-label={`Remove ${label.toLowerCase()}`}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <XIcon className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </FormField>
  );
}

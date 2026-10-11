import Image from "next/image";
import Link from "next/link";

import { BRAND_NAME } from "@/lib/constants";
import { cn } from "@/lib/utils";

/** Cropped from the app's master logo (672×500); ratio 1.344. */
const MARK_SRC = "/brand/ore-care-logo-mark.png";
const MARK_RATIO = 672 / 500;

const HEIGHTS = { sm: 36, md: 46, lg: 64, xl: 96 } as const;

export function SparkleLogoIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn("size-6 text-brand-600 shrink-0", className)}
    >
      <path d="M12 2C12 7.5 7.5 12 2 12C7.5 12 12 16.5 12 22C12 16.5 16.5 12 22 12C16.5 12 12 7.5 12 2Z" />
      <circle cx="4.5" cy="4.5" r="1.5" />
      <circle cx="19.5" cy="6.5" r="1.5" />
      <circle cx="18" cy="18.5" r="1.5" />
    </svg>
  );
}

interface LogoProps {
  size?: keyof typeof HEIGHTS;
  href?: string;
  preload?: boolean;
  className?: string;
  variant?: "classic" | "modern";
}

/** The ORÈ CARE official brand logo. Defaults to the authentic 3D metallic mark (variant="classic"). */
export function Logo({ size = "md", href, preload = false, className, variant = "classic" }: LogoProps) {
  if (variant === "modern") {
    const content = (
      <span className={cn("inline-flex items-center gap-2 select-none", className)}>
        <SparkleLogoIcon className={size === "sm" ? "size-5" : size === "lg" ? "size-7" : "size-6"} />
        <span
          className={cn(
            "font-extrabold tracking-tight text-ink",
            size === "sm" ? "text-base" : size === "lg" ? "text-2xl" : "text-lg sm:text-xl",
          )}
        >
          {BRAND_NAME}
        </span>
      </span>
    );

    if (!href) return content;

    return (
      <Link
        href={href}
        aria-label={`${BRAND_NAME} home`}
        className="inline-flex shrink-0 items-center rounded-xs transition-opacity duration-200 hover:opacity-85 focus-visible:outline-brand-500"
      >
        {content}
      </Link>
    );
  }

  const height = HEIGHTS[size];
  const width = Math.round(height * MARK_RATIO);
  const image = (
    <Image
      src={MARK_SRC}
      alt={BRAND_NAME}
      width={width}
      height={height}
      priority={preload}
      className={cn("select-none object-contain", className)}
      style={{ height, width }}
    />
  );

  if (!href) return image;

  return (
    <Link
      href={href}
      aria-label={`${BRAND_NAME} home`}
      className="inline-flex shrink-0 items-center rounded-xs transition-opacity duration-200 hover:opacity-85 focus-visible:outline-brand-500"
    >
      {image}
    </Link>
  );
}

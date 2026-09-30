import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

const LOGO_SRC = "/images/ore-care-logo.png";

interface BrandLogoProps {
  className?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  showBadge?: boolean;
  badgeLabel?: string;
  href?: string;
  priority?: boolean;
}

/** The logo asset is a square canvas; width and height must stay equal or Next.js warns about distortion. */
const SIZE_MAP = {
  xs: { px: 36, className: "size-9" },
  sm: { px: 48, className: "size-12" },
  md: { px: 64, className: "size-16" },
  lg: { px: 88, className: "size-22" },
  xl: { px: 120, className: "size-30" },
} as const;

export function BrandLogo({
  className,
  size = "md",
  showBadge = false,
  badgeLabel = "ADMIN",
  href,
  priority = false,
}: BrandLogoProps) {
  const config = SIZE_MAP[size];

  const content = (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <Image
        src={LOGO_SRC}
        alt="ORÈ CARE"
        width={config.px}
        height={config.px}
        priority={priority}
        className={cn("object-contain", config.className)}
      />
      {showBadge && (
        <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-primary">
          {badgeLabel}
        </span>
      )}
    </span>
  );

  if (href) {
    return (
      <Link href={href} aria-label="ORÈ CARE home" className="inline-flex rounded-lg transition-opacity hover:opacity-90">
        {content}
      </Link>
    );
  }

  return content;
}

/** Compact lavender tile carrying the original indigo logo, used where the full mark is too small to read. */
export function BrandEmblem({
  size = 36,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      style={{ width: size, height: size }}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-white via-[#F3F1FE] to-[#E4DFFB] shadow-sm shadow-[#4F46E5]/15 ring-1 ring-[#8B5CF6]/25",
        className
      )}
    >
      <Image
        src={LOGO_SRC}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        className="size-full scale-[1.45] object-contain"
      />
    </span>
  );
}

/** Text wordmark for tight horizontal spaces (sidebar, mobile header), in the logo's indigo-to-violet gradient. */
export function BrandWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("flex flex-col leading-none", className)}>
      <span className="bg-gradient-to-r from-[#4338CA] via-[#4F46E5] to-[#8B5CF6] bg-clip-text font-serif text-[16px] font-semibold tracking-[0.18em] text-transparent dark:from-[#A5B4FC] dark:via-[#C7D2FE] dark:to-[#C4B5FD]">
        ORÈ CARE
      </span>
    </span>
  );
}

import {
  BadgePercent,
  Clock,
  Droplets,
  FlaskConical,
  Gem,
  Gift,
  Heart,
  Leaf,
  type LucideIcon,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Truck,
} from "lucide-react";

import { AI_ANALYSIS_HREF, SKIN_QUIZ_HREF } from "@/config/navigation";
import type { BannerHighlightIcon, HomeBanner } from "@/types/banner";

export const HIGHLIGHT_ICONS: Record<BannerHighlightIcon, LucideIcon> = {
  sparkles: Sparkles,
  "scan-face": ScanFace,
  leaf: Leaf,
  heart: Heart,
  truck: Truck,
  "shield-check": ShieldCheck,
  star: Star,
  gift: Gift,
  droplets: Droplets,
  sun: Sun,
  gem: Gem,
  "badge-percent": BadgePercent,
  flask: FlaskConical,
  clock: Clock,
};

/** Shown until the first banner is published from the dashboard, or when the API is unreachable. */
export const DEFAULT_HOME_BANNER: HomeBanner = {
  id: "default-hero",
  subheading: "Beauty powered by AI",
  heading: "Your Personal\nAI Beauty Assistant",
  description:
    "Get to know your skin. Discover the right products. Build a routine that works for you — with the power of AI, expert insights, and trusted beauty brands.",
  imageUrl: "/images/hero-girl.png",
  highlights: [
    { icon: "scan-face", title: "AI Skin Analysis", text: "Get personalized recommendations" },
    { icon: "leaf", title: "Curated Products", text: "Premium skincare & beauty essentials" },
    { icon: "heart", title: "Track Your Favorites", text: "Save products to your wishlist" },
    { icon: "truck", title: "Fast & Reliable Delivery", text: "Beauty at your doorstep" },
  ],
  ctaLabel: "Start Your Beauty Journey",
  ctaUrl: AI_ANALYSIS_HREF,
  secondaryCtaLabel: "Take a Skin Quiz",
  secondaryCtaUrl: SKIN_QUIZ_HREF,
};

/** Non-empty heading lines; with more than one, the last is the highlighted line. */
export function headingLines(heading: string | null): string[] {
  return (heading ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function isExternalLink(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

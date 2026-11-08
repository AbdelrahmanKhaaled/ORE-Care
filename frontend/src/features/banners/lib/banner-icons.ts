import {
  BadgePercentIcon,
  ClockIcon,
  DropletsIcon,
  FlaskConicalIcon,
  GemIcon,
  GiftIcon,
  HeartIcon,
  LeafIcon,
  type LucideIcon,
  ScanFaceIcon,
  ShieldCheckIcon,
  SparklesIcon,
  StarIcon,
  SunIcon,
  TruckIcon,
} from "lucide-react";
import type { BannerHighlightIcon } from "@/types/admin";

/** Same keys and drawings as the storefront slider (customer `HIGHLIGHT_ICONS`). */
export const BANNER_ICON_OPTIONS: ReadonlyArray<{ value: BannerHighlightIcon; label: string; icon: LucideIcon }> = [
  { value: "sparkles", label: "Sparkles", icon: SparklesIcon },
  { value: "scan-face", label: "Face scan", icon: ScanFaceIcon },
  { value: "leaf", label: "Leaf", icon: LeafIcon },
  { value: "heart", label: "Heart", icon: HeartIcon },
  { value: "truck", label: "Delivery", icon: TruckIcon },
  { value: "shield-check", label: "Shield", icon: ShieldCheckIcon },
  { value: "star", label: "Star", icon: StarIcon },
  { value: "gift", label: "Gift", icon: GiftIcon },
  { value: "droplets", label: "Droplets", icon: DropletsIcon },
  { value: "sun", label: "Sun", icon: SunIcon },
  { value: "gem", label: "Gem", icon: GemIcon },
  { value: "badge-percent", label: "Discount", icon: BadgePercentIcon },
  { value: "flask", label: "Lab", icon: FlaskConicalIcon },
  { value: "clock", label: "Clock", icon: ClockIcon },
];

export function bannerIcon(value: BannerHighlightIcon | "" | null | undefined): LucideIcon {
  return BANNER_ICON_OPTIONS.find((option) => option.value === value)?.icon ?? SparklesIcon;
}

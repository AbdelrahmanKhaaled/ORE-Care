import {
  CircleDot,
  Contrast,
  Droplet,
  Droplets,
  Flame,
  Flower2,
  Gem,
  Hourglass,
  Leaf,
  Palette,
  ScanFace,
  ShieldAlert,
  Smile,
  Sun,
  SunDim,
  Timer,
  Waves,
  Wind,
  type LucideIcon,
} from "lucide-react";

import type { ProductPreference } from "@/types/skin-profile";

/** Illustrations for the seeded codes; any other code an admin adds falls back to `Sparkles`. */
export const SKIN_TYPE_ICONS: Partial<Record<string, LucideIcon>> = {
  OILY: Droplets,
  DRY: Wind,
  COMBINATION: Contrast,
  SENSITIVE: Flower2,
  NORMAL: Smile,
};

export const CONCERN_ICONS: Partial<Record<string, LucideIcon>> = {
  ACNE: CircleDot,
  DARK_SPOTS: Sun,
  DRYNESS: Droplet,
  WRINKLES: Waves,
  REDNESS: Flame,
  UNEVEN_TONE: Palette,
  LARGE_PORES: ScanFace,
  BARRIER_DAMAGE: ShieldAlert,
  AGING: Hourglass,
  PIGMENTATION: SunDim,
};

export const PREFERENCE_ICONS: Record<ProductPreference, LucideIcon> = {
  NATURAL: Leaf,
  PREMIUM: Gem,
  SIMPLE_ROUTINE: Timer,
};
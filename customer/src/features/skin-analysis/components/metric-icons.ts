import { CircleDot, Droplets, Leaf, Sparkles, Waves, type LucideIcon } from "lucide-react";

import type { SkinMetric } from "@/types/skin-analysis";

/** The icons beside each metric on the app's AI screens. */
export const METRIC_ICONS: Record<SkinMetric, LucideIcon> = {
  HYDRATION: Droplets,
  BRIGHTNESS: Sparkles,
  PORES: CircleDot,
  SENSITIVITY: Leaf,
  TEXTURE: Waves,
};

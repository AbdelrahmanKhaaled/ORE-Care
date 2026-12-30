"use client";

import type { ReactNode } from "react";

import { useFeature } from "@/features/recommendations/hooks/use-recommendations";
import type { Features } from "@/types/recommendations";

/** Shows a way into a feature only once it has been released; unknown counts as not released. */
export function IfReleased({ feature, children }: { feature: keyof Features; children: ReactNode }) {
  return useFeature(feature) ? children : null;
}

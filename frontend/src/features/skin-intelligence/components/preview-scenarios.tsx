"use client";

import { BrandButton } from "@/design-system/components/buttons";
import { EMPTY_PREVIEW_PROFILE } from "@/features/skin-routine/components/preview-profile-fields";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import type { PreviewProfile } from "@/types/skin-routine";
import { INTELLIGENCE_COPY } from "../copy";

export type ScenarioKey = "guest" | "newCustomer" | "profileOnly" | "returning" | "declined" | "allergyUnknown" | "generalCare" | "budget";
/** Made-up customers. None of them is taken from a real one. */
export const SCENARIOS: Record<ScenarioKey, { viewer: "CUSTOMER" | "GUEST"; profile: PreviewProfile | null }> = {
  guest: { viewer: "GUEST", profile: null },
  newCustomer: { viewer: "CUSTOMER", profile: null },
  profileOnly: { viewer: "CUSTOMER", profile: EMPTY_PREVIEW_PROFILE },
  returning: { viewer: "CUSTOMER", profile: EMPTY_PREVIEW_PROFILE },
  declined: { viewer: "CUSTOMER", profile: { ...EMPTY_PREVIEW_PROFILE, personalization: "DECLINED" } },
  allergyUnknown: { viewer: "CUSTOMER", profile: { ...EMPTY_PREVIEW_PROFILE, allergiesUnknown: true } },
  generalCare: { viewer: "CUSTOMER", profile: { ...EMPTY_PREVIEW_PROFILE, ageRange: "UNDER_18" } },
  budget: { viewer: "CUSTOMER", profile: { ...EMPTY_PREVIEW_PROFILE, complexity: "COMPLETE", budget: 100 } },
};

export function ScenarioPicker({ keys, onPick }: { keys: readonly ScenarioKey[]; onPick: (key: ScenarioKey) => void }) {
  const copy = INTELLIGENCE_COPY[useIntelligenceLanguage().locale].scenarios;
  return (
    <div role="group" aria-label={copy.title} className="flex flex-col gap-2 text-xs">
      <span className="font-semibold text-foreground">{copy.title}</span>
      <span className="text-muted-foreground">{copy.hint}</span>
      <span className="flex flex-wrap gap-2">{keys.map((key) => <BrandButton key={key} variant="outline" size="xs" onClick={() => onPick(key)}>{copy[key]}</BrandButton>)}</span>
    </div>
  );
}

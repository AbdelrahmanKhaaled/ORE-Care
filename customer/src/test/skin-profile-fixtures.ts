import type { SkinProfile, SkinProfileOptions } from "@/types/skin-profile";

/** Shaped like the seeded `/skin-profile/*` master data. */
export const skinOptions: SkinProfileOptions = {
  skinTypes: [
    { id: "st-oily", code: "OILY", name: "Oily Skin", description: "Excess sebum and visible pores.", iconUrl: null },
    { id: "st-dry", code: "DRY", name: "Dry Skin", description: "Tightness and flaking.", iconUrl: null },
    { id: "st-combo", code: "COMBINATION", name: "Combination Skin", description: "Oily T-zone, drier cheeks.", iconUrl: null },
  ],
  concerns: [
    { id: "sc-acne", code: "ACNE", name: "Acne & Blemishes", description: "Breakouts and clogged pores.", iconUrl: null },
    { id: "sc-spots", code: "DARK_SPOTS", name: "Dark Spots", description: "Uneven melanin patches.", iconUrl: null },
    { id: "sc-red", code: "REDNESS", name: "Redness & Sensitivity", description: null, iconUrl: null },
  ],
  goals: [
    { id: "bg-hyd", code: "HYDRATION", name: "Deep Hydration" },
    { id: "bg-glow", code: "BRIGHTENING", name: "Radiant Glow" },
    { id: "bg-clear", code: "CLEAR_SKIN", name: "Blemish Defense" },
  ],
};

export const emptySkinProfile: SkinProfile = {
  exists: false,
  skinType: null,
  concerns: [],
  goals: [],
  questionnaire: null,
  createdAt: null,
  updatedAt: null,
};

/** Combination skin, 25–35, natural products, hydration goal and acne + dark spots concerns. */
export function skinProfile(overrides: Partial<SkinProfile> = {}): SkinProfile {
  return {
    exists: true,
    skinType: skinOptions.skinTypes[2]!,
    concerns: [skinOptions.concerns[0]!, skinOptions.concerns[1]!],
    goals: [skinOptions.goals[0]!],
    questionnaire: { ageRange: "AGE_25_35", productPreference: "NATURAL", submittedAt: "2026-10-01T10:00:00.000Z" },
    createdAt: "2026-09-20T10:00:00.000Z",
    updatedAt: "2026-10-01T10:00:00.000Z",
    ...overrides,
  };
}

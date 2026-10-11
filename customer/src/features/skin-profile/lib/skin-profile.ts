import { z } from "zod";

import { isApiError } from "@/types/api-error";
import type {
  AgeRange,
  ProductPreference,
  SkinProfile,
  SkinProfileInput,
  SkinProfileOptions,
  SkinProfileUpdate,
} from "@/types/skin-profile";

export const SKIN_PROFILE_PATH = "/account/skin-profile";

/** `MAX_CONCERN_SELECTIONS` / `MAX_GOAL_SELECTIONS` (backend/src/modules/skin-profile/skin-profile.validation.ts). */
export const MAX_SELECTIONS = 10;

/** Labels for the backend `AgeRange` values, as on the app's Step 2 of 3. */
export const AGE_RANGES: { value: AgeRange; label: string }[] = [
  { value: "AGE_18_25", label: "18–25" },
  { value: "AGE_25_35", label: "25–35" },
  { value: "AGE_35_PLUS", label: "35+" },
];

/** Labels for the backend `ProductPreference` values, as on the app's Step 2 of 3. */
export const PRODUCT_PREFERENCES: { value: ProductPreference; label: string; description: string }[] = [
  { value: "NATURAL", label: "Natural products", description: "Clean, organic ingredients" },
  { value: "PREMIUM", label: "Premium products", description: "Advanced formulas & technology" },
  { value: "SIMPLE_ROUTINE", label: "Simple routine", description: "Quick, minimal steps" },
];

export const ageRangeLabel = (value: AgeRange) => AGE_RANGES.find((option) => option.value === value)?.label ?? value;
export const preferenceLabel = (value: ProductPreference) =>
  PRODUCT_PREFERENCES.find((option) => option.value === value)?.label ?? value;

const ageRangeValues = AGE_RANGES.map((option) => option.value) as [AgeRange, ...AgeRange[]];
const preferenceValues = PRODUCT_PREFERENCES.map((option) => option.value) as [ProductPreference, ...ProductPreference[]];

const selection = (noun: string) =>
  z
    .array(z.string())
    .max(MAX_SELECTIONS, `Choose up to ${MAX_SELECTIONS} ${noun}`)
    .refine((ids) => new Set(ids).size === ids.length, `Each ${noun.replace(/s$/, "")} can only be chosen once`);

/** Rules mirror `createSkinProfileSchema`; concerns and goals may be left empty, as the backend allows. */
export const skinProfileSchema = z.object({
  skinTypeId: z.string().min(1, "Choose the skin type that describes you best"),
  ageRange: z
    .union([z.enum(ageRangeValues), z.literal("")])
    .refine((value) => value !== "", "Choose your age range")
    .transform((value) => value as AgeRange),
  productPreference: z
    .union([z.enum(preferenceValues), z.literal("")])
    .refine((value) => value !== "", "Choose the kind of products you prefer")
    .transform((value) => value as ProductPreference),
  beautyGoalIds: selection("goals"),
  concernIds: selection("concerns"),
});

export type SkinProfileFormValues = z.input<typeof skinProfileSchema>;
export type SkinProfileField = keyof SkinProfileFormValues;

/** The app's three quiz steps and the answers each one collects. */
export const SKIN_PROFILE_STEPS: { title: string; description: string; fields: SkinProfileField[] }[] = [
  {
    title: "Tell us about your skin",
    description: "Select the skin type that best describes your face.",
    fields: ["skinTypeId"],
  },
  {
    title: "Your beauty goals",
    description: "Help us personalise your experience.",
    fields: ["ageRange", "productPreference", "beautyGoalIds"],
  },
  { title: "What concerns you most?", description: "Select all that apply.", fields: ["concernIds"] },
];

export const EMPTY_SKIN_PROFILE_VALUES: SkinProfileFormValues = {
  skinTypeId: "",
  ageRange: "",
  productPreference: "",
  beautyGoalIds: [],
  concernIds: [],
};

/** Saved answers as form values; choices the store no longer offers are dropped so they can't block a save. */
export function skinProfileFormValues(profile: SkinProfile | undefined, options: SkinProfileOptions): SkinProfileFormValues {
  if (!profile?.exists) return EMPTY_SKIN_PROFILE_VALUES;
  const active = (ids: string[], available: { id: string }[]) => ids.filter((id) => available.some((option) => option.id === id));
  const skinTypeId = profile.skinType?.id ?? "";
  return {
    skinTypeId: options.skinTypes.some((option) => option.id === skinTypeId) ? skinTypeId : "",
    ageRange: profile.questionnaire?.ageRange ?? "",
    productPreference: profile.questionnaire?.productPreference ?? "",
    beautyGoalIds: active(profile.goals.map((goal) => goal.id), options.goals),
    concernIds: active(profile.concerns.map((concern) => concern.id), options.concerns),
  };
}

/** The first step holding an error, so a failed save shows the customer where to look. */
export function firstStepWithError(errors: Partial<Record<SkinProfileField, string>>): number {
  const index = SKIN_PROFILE_STEPS.findIndex((step) => step.fields.some((field) => errors[field]));
  return index === -1 ? 0 : index;
}

/** Validates only the answers on one step. */
export function validateStep(step: number, values: SkinProfileFormValues): Partial<Record<SkinProfileField, string>> {
  const fields = SKIN_PROFILE_STEPS[step]?.fields ?? [];
  const result = skinProfileSchema.safeParse(values);
  if (result.success) return {};
  const errors: Partial<Record<SkinProfileField, string>> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0] as SkinProfileField;
    if (fields.includes(field) && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Only what changed since the saved profile; empty means there is nothing to send. */
export function skinProfileChanges(profile: SkinProfile, values: SkinProfileInput): SkinProfileUpdate {
  const changes: SkinProfileUpdate = {};
  if (values.skinTypeId !== profile.skinType?.id) changes.skinTypeId = values.skinTypeId;
  if (values.ageRange !== profile.questionnaire?.ageRange) changes.ageRange = values.ageRange;
  if (values.productPreference !== profile.questionnaire?.productPreference) changes.productPreference = values.productPreference;
  if (!sameIds(values.beautyGoalIds, profile.goals.map((goal) => goal.id))) changes.beautyGoalIds = values.beautyGoalIds;
  if (!sameIds(values.concernIds, profile.concerns.map((concern) => concern.id))) changes.concernIds = values.concernIds;
  return changes;
}

export type SkinProfileSaveProblem = {
  message: string;
  fields: Partial<Record<SkinProfileField, string>>;
  /** Reload the choices (a choice was retired) or the saved profile (it changed elsewhere). */
  reload: "options" | "profile" | null;
};

/** Customer-facing explanation of a rejected save (backend `skin-profile.service.ts`). */
export function skinProfileSaveProblem(error: unknown): SkinProfileSaveProblem {
  if (!isApiError(error)) {
    return { message: "We couldn't save your skin profile. Please try again.", fields: {}, reload: null };
  }
  if (error.status === 0) {
    return { message: "We couldn't reach ORÈ CARE. Check your connection and try again.", fields: {}, reload: null };
  }
  if (error.status === 400) {
    return {
      message: "Some of your choices are no longer available. We've refreshed the list, please review your answers.",
      fields: {},
      reload: "options",
    };
  }
  if (error.status === 409 || error.status === 404) {
    return {
      message: "Your skin profile was changed on another device. We've loaded the latest version, please save again.",
      fields: {},
      reload: "profile",
    };
  }
  if (error.status === 422) {
    const fields: Partial<Record<SkinProfileField, string>> = {};
    for (const issue of error.errors) {
      const key = issue.path.split(".").find((part) => part in EMPTY_SKIN_PROFILE_VALUES) as SkinProfileField | undefined;
      if (key && !fields[key]) fields[key] = issue.message;
    }
    return { message: "Some answers need another look.", fields, reload: null };
  }
  return { message: "We couldn't save your skin profile right now. Please try again.", fields: {}, reload: null };
}

/** The saved answers in a stable shape for features that build on them, such as the AI skin analysis. */
export interface SkinProfileSnapshot {
  skinType: { code: string; name: string };
  ageRange: AgeRange;
  productPreference: ProductPreference;
  concerns: { code: string; name: string }[];
  goals: { code: string; name: string }[];
  updatedAt: string | null;
}

export function toSkinProfileSnapshot(profile: SkinProfile | undefined): SkinProfileSnapshot | null {
  if (!profile?.exists || !profile.skinType || !profile.questionnaire) return null;
  const ref = ({ code, name }: { code: string; name: string }) => ({ code, name });
  return {
    skinType: ref(profile.skinType),
    ageRange: profile.questionnaire.ageRange,
    productPreference: profile.questionnaire.productPreference,
    concerns: profile.concerns.map(ref),
    goals: profile.goals.map(ref),
    updatedAt: profile.updatedAt,
  };
}

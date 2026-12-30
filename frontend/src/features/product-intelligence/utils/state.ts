import type { IntelligenceField, IntelligenceState, RoutineStep } from "@/types/product-intelligence";
import { isApiError, apiErrorReason } from "@/types/api-error";
import { SERVER_MESSAGES_AR, type Copy, type Locale } from "../copy";

export const EMPTY_STATE: IntelligenceState = {
  careClass: "UNCLASSIFIED",
  routineStepId: null,
  useMorning: null,
  useEvening: null,
  usageFrequency: null,
  maxUsesPerWeek: null,
  instructionsAr: null,
  instructionsEn: null,
  applicationNotesAr: null,
  applicationNotesEn: null,
  ingredientsDeclaration: "NOT_PROVIDED",
  ingredientsSource: null,
  allergenDeclaration: "NOT_PROVIDED",
  sensitiveSkin: "UNKNOWN",
  generalCare: "UNKNOWN",
  restrictionStatus: "NOT_REVIEWED",
  warningsAr: null,
  warningsEn: null,
  routineEnabled: false,
  recommendationEnabled: true,
  adminPriority: 0,
  skinTypeIds: [],
  skinConcernIds: [],
  beautyGoalIds: [],
  ingredients: [],
  allergens: [],
};
export const STATE_FIELDS = Object.keys(EMPTY_STATE) as IntelligenceField[];

export const LIST_FIELDS = ["skinTypeIds", "skinConcernIds", "beautyGoalIds", "ingredients", "allergens"] as const;
export const isListField = (field: IntelligenceField) => (LIST_FIELDS as readonly string[]).includes(field);

/** What a template may hold; mirrors the API, which rejects anything else. */
export const TEMPLATE_FIELDS = [
  "careClass",
  "routineStepId",
  "useMorning",
  "useEvening",
  "usageFrequency",
  "maxUsesPerWeek",
  "instructionsAr",
  "instructionsEn",
  "applicationNotesAr",
  "applicationNotesEn",
  "adminPriority",
  "skinTypeIds",
  "skinConcernIds",
  "beautyGoalIds",
] as const satisfies readonly IntelligenceField[];

const TEXT_LIMITS: Partial<Record<IntelligenceField, number>> = {
  instructionsAr: 5000,
  instructionsEn: 5000,
  applicationNotesAr: 2000,
  applicationNotesEn: 2000,
  ingredientsSource: 500,
  warningsAr: 5000,
  warningsEn: 5000,
};
export const textLimit = (field: IntelligenceField) => TEXT_LIMITS[field] ?? null;

/** Fields the API does not treat as affecting safe use. Only used to warn before saving; the API decides. */
const NON_SAFETY: ReadonlySet<IntelligenceField> = new Set([
  "ingredientsSource",
  "routineEnabled",
  "recommendationEnabled",
  "adminPriority",
  "skinConcernIds",
  "beautyGoalIds",
]);

function comparable(field: IntelligenceField, state: IntelligenceState): string {
  const value = state[field];
  if (field === "ingredients") return JSON.stringify(state.ingredients.map((i) => [i.ingredientId, i.isKey]));
  if (field === "allergens") return state.allergens.map((a) => `${a.ingredientId}:${a.presence}`).sort().join();
  if (Array.isArray(value)) return [...(value as string[])].sort().join();
  // Text is compared the way the API stores it: trimmed, and empty means not set.
  return JSON.stringify(typeof value === "string" ? value.trim() || null : value);
}

export function changedFields(before: IntelligenceState, after: IntelligenceState): IntelligenceField[] {
  return STATE_FIELDS.filter((field) => comparable(field, before) !== comparable(field, after));
}

export function toChanges(before: IntelligenceState, after: IntelligenceState): Partial<IntelligenceState> {
  return Object.fromEntries(changedFields(before, after).map((field) => [field, after[field]]));
}

export function affectsSafety(before: IntelligenceState, after: IntelligenceState): boolean {
  const ids = (state: IntelligenceState) => state.ingredients.map((i) => i.ingredientId).sort().join();
  return changedFields(before, after).some((field) =>
    field === "ingredients" ? ids(before) !== ids(after) : !NON_SAFETY.has(field)
  );
}

/** Applies one edit plus the changes that logically come with it. Nothing is ever marked as safe, none or complete for the admin. */
export function withField<K extends IntelligenceField>(
  state: IntelligenceState,
  field: K,
  value: IntelligenceState[K],
  steps: readonly RoutineStep[] = []
): IntelligenceState {
  const next: IntelligenceState = { ...state, [field]: value };
  if (field === "usageFrequency" && value !== "WEEKLY_LIMIT") next.maxUsesPerWeek = null;
  if (field === "careClass" && value !== "FACE_SKINCARE") next.routineEnabled = false;
  if (field === "ingredients" && next.ingredients.length > 0 && state.ingredientsDeclaration === "NOT_PROVIDED") {
    next.ingredientsDeclaration = "PARTIAL";
  }
  if (field === "allergens" && next.allergens.length > 0) next.allergenDeclaration = "DECLARED";
  if (field === "routineStepId" && state.useMorning === null && state.useEvening === null) {
    const step = steps.find((item) => item.id === value);
    if (step) {
      next.useMorning = step.defaultMorning;
      next.useEvening = step.defaultEvening;
    }
  }
  return next;
}

export type FieldErrors = Partial<Record<IntelligenceField, string>>;

/** The same contradictions the API rejects, found before saving and in the admin's language. Missing data is not an error. */
export function validateState(state: IntelligenceState, isAllergen: (ingredientId: string) => boolean, t: Copy): FieldErrors {
  const errors: FieldErrors = {};
  const { validation } = t;
  const max = state.maxUsesPerWeek;
  if (state.usageFrequency === "WEEKLY_LIMIT") {
    if (max === null) errors.maxUsesPerWeek = validation.weeklyRequired;
    else if (!Number.isInteger(max) || max < 1 || max > 7) errors.maxUsesPerWeek = validation.number(1, 7);
  }
  if (!Number.isInteger(state.adminPriority) || state.adminPriority < 0 || state.adminPriority > 100) {
    errors.adminPriority = validation.number(0, 100);
  }
  if (state.useMorning === false && state.useEvening === false) errors.useMorning = validation.period;
  if (state.ingredientsDeclaration === "NOT_PROVIDED" && state.ingredients.length > 0) {
    errors.ingredientsDeclaration = validation.ingredientsNeedStatus;
  }
  if (state.ingredientsDeclaration !== "NOT_PROVIDED" && state.ingredients.length === 0) errors.ingredients = validation.ingredientsNeeded;
  if (state.allergenDeclaration === "DECLARED" && state.allergens.length === 0) errors.allergens = validation.allergensNeeded;
  if (state.allergenDeclaration !== "DECLARED" && state.allergens.length > 0) errors.allergenDeclaration = validation.allergensNeedStatus;
  if (state.allergenDeclaration === "NONE_DECLARED" && state.ingredients.some((i) => isAllergen(i.ingredientId))) {
    errors.allergenDeclaration = validation.allergenInIngredients;
  }
  const hasWarnings = Boolean(state.warningsAr?.trim() || state.warningsEn?.trim());
  if (state.restrictionStatus === "HAS_RESTRICTIONS" && !hasWarnings) errors.warningsEn = validation.restrictionsNeeded;
  if (state.restrictionStatus !== "HAS_RESTRICTIONS" && hasWarnings) errors.restrictionStatus = validation.restrictionsStatus;
  if (state.routineEnabled && state.careClass !== "FACE_SKINCARE") errors.routineEnabled = validation.routineFaceOnly;
  for (const field of STATE_FIELDS) {
    const limit = textLimit(field);
    if (limit !== null && ((state[field] as string | null) ?? "").trim().length > limit) errors[field] = validation.max(limit);
  }
  return errors;
}

// ---- API errors in the admin's language ----

export function serverMessage(message: string, locale: Locale): string {
  return locale === "ar" ? (SERVER_MESSAGES_AR[message] ?? message) : message;
}

export const isStaleError = (error: unknown) => apiErrorReason(error) === "STALE_VERSION";

export function errorText(error: unknown, t: Copy, locale: Locale): string {
  if (!isApiError(error)) return t.errors.server;
  if (isStaleError(error)) return t.errors.stale;
  if (error.status === 401) return t.errors.session;
  if (error.status === 403) return t.errors.forbidden;
  if (error.status === 404) return t.errors.notFound;
  if (error.status === 0 || [502, 503, 504].includes(error.status)) return t.errors.network;
  if (error.status >= 500) return t.errors.server;
  const missing = error.details?.missingFields;
  if (Array.isArray(missing)) {
    const names = missing.map((code) => t.missing[code as keyof Copy["missing"]] ?? String(code));
    return `${t.errors.missing}: ${names.join(locale === "ar" ? "، " : ", ")}`;
  }
  if (error.errors.length > 0) return error.errors.map((issue) => serverMessage(issue.message, locale)).join(" · ");
  return serverMessage(error.message, locale);
}

/** Field messages of a 422, keyed by the first real path segment ("changes.maxUsesPerWeek" → "maxUsesPerWeek"). */
export function serverFieldErrors(error: unknown, locale: Locale): Record<string, string> {
  if (!isApiError(error)) return {};
  const result: Record<string, string> = {};
  for (const issue of error.errors) {
    const field = issue.path.split(".").find((part) => !["body", "changes", "fields"].includes(part));
    if (field) result[field] ??= serverMessage(issue.message, locale);
  }
  return result;
}

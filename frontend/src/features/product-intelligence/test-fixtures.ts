import type { IntelligenceOptions, IntelligenceSummary, ProductIntelligence } from "@/types/product-intelligence";
import { EMPTY_STATE } from "./utils/state";

/** Synthetic data for automated tests only. Names and rules here describe nothing real. */
export const uid = (n: number) => `0190b000-0000-7000-8000-${String(n).padStart(12, "0")}`;
export const PRODUCT_ID = uid(1);
export const OTHER_ID = uid(2);

export const options: IntelligenceOptions = {
  skinTypes: [
    { id: uid(11), code: "OILY", nameEn: "Oily", nameAr: "دهنية" },
    { id: uid(12), code: "DRY", nameEn: "Dry", nameAr: "جافة" },
  ],
  skinConcerns: [{ id: uid(21), code: "ACNE", nameEn: "Acne", nameAr: "حب الشباب" }],
  beautyGoals: [{ id: uid(31), code: "GLOW", nameEn: "Glow", nameAr: null }],
  routineSteps: [
    { id: uid(41), version: 1, code: "CLEANSER", nameEn: "Cleanser", nameAr: "غسول", sortOrder: 10, defaultMorning: true, defaultEvening: true, isCore: true, isActive: true },
    { id: uid(42), version: 1, code: "SUNSCREEN", nameEn: "Sunscreen", nameAr: "واقي شمس", sortOrder: 60, defaultMorning: true, defaultEvening: false, isCore: true, isActive: true },
  ],
  ingredientGroups: [{ id: uid(51), code: "TEST_GROUP", nameEn: "Test group", nameAr: "مجموعة اختبار" }],
  templates: [{ id: uid(61), name: "Test cleanser template", description: null }],
};

export function intelligence(over: Partial<ProductIntelligence> = {}): ProductIntelligence {
  return {
    product: { id: PRODUCT_ID, name: "Test Serum", nameEn: "Test Serum", nameAr: "سيروم اختبار", sku: "T-1", status: "ACTIVE", legacyIngredients: "Aqua, Test A", legacyHowToUse: null },
    intelligence: EMPTY_STATE,
    labels: { routineStep: null, skinTypes: [], skinConcerns: [], beautyGoals: [], ingredients: [], allergens: [] },
    ingredientsReview: "NOT_PROVIDED",
    completeness: {
      routine: { percent: 0, missing: ["CLASSIFICATION", "INGREDIENTS"] },
      recommendation: { percent: 0, missing: ["CLASSIFICATION"] },
    },
    eligibility: {
      routine: { eligible: false, reasons: ["NOT_CLASSIFIED", "NOT_APPROVED"], blockedSkinTypeIds: [] },
      recommendation: { eligible: true, reasons: [] },
    },
    review: {
      status: "DRAFT", version: 0, approvalCurrent: false, safetyVersion: 0, approvedVersion: null, note: null, reviewedAt: null,
      reviewedBy: null, createdAt: null, createdBy: null, updatedAt: null, updatedBy: null,
    },
    applicableRules: [],
    relations: { similar: [], complementary: [] },
    ...over,
  };
}

/** A product that is complete and approved. */
export function approved(over: Partial<ProductIntelligence> = {}): ProductIntelligence {
  const base = intelligence();
  return {
    ...base,
    intelligence: {
      ...EMPTY_STATE,
      careClass: "FACE_SKINCARE",
      routineStepId: uid(41),
      useMorning: true,
      useEvening: true,
      usageFrequency: "DAILY",
      instructionsAr: "نص اختبار",
      instructionsEn: "Test instructions",
      ingredientsDeclaration: "COMPLETE",
      ingredients: [{ ingredientId: uid(71), isKey: false }],
      allergenDeclaration: "NONE_DECLARED",
      sensitiveSkin: "SUITABLE",
      generalCare: "UNKNOWN",
      restrictionStatus: "NONE",
      routineEnabled: true,
      skinTypeIds: [uid(11)],
      skinConcernIds: [uid(21)],
    },
    labels: { ...base.labels, ingredients: [{ id: uid(71), nameEn: "Test ingredient A", nameAr: "مكوّن اختبار أ", isActive: true, isAllergen: false }] },
    ingredientsReview: "REVIEWED_APPROVED",
    completeness: { routine: { percent: 100, missing: [] }, recommendation: { percent: 100, missing: [] } },
    eligibility: { routine: { eligible: true, reasons: [], blockedSkinTypeIds: [] }, recommendation: { eligible: true, reasons: [] } },
    review: { ...base.review, status: "APPROVED", version: 5, approvalCurrent: true, safetyVersion: 2, approvedVersion: 5 },
    ...over,
  };
}

export const summary = (productId: string, over: Partial<IntelligenceSummary> = {}): IntelligenceSummary => ({
  productId,
  careClass: "FACE_SKINCARE",
  reviewStatus: "PENDING_REVIEW",
  version: 3,
  routineCompleteness: 72,
  recommendationCompleteness: 100,
  missingFields: ["ALLERGENS"],
  routineEligibility: { eligible: false, reasons: ["NOT_APPROVED"] },
  recommendationEligibility: { eligible: true, reasons: [] },
  approvalWithdrawnBy: null,
  reviewNote: null,
  ...over,
});

export const EDITOR = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "PRODUCTS_UPDATE"]) };
export const APPROVER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "PRODUCT_INTELLIGENCE_APPROVE"]) };
export const VIEWER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) };
export const page = <T,>(items: T[]) => ({ items, pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 } });

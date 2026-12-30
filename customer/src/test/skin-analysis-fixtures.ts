import type { Recommendation, RecommendationsPage, SkinAnalysis, SkinAnalysisPage, SkinAnalysisSummary, SkinAssessment } from "@/types/skin-analysis";

/** Shaped like `POST /skin-analysis`, including the fields kept for older apps. */
export function completedAnalysis(overrides: Partial<SkinAnalysis> = {}, assessment: Partial<SkinAssessment> = {}): SkinAnalysis {
  const legacyFields = { skinType: { id: "st-oily", code: "OILY", name: "Oily" }, concerns: [], confidenceScore: null, metrics: [], headlineGoal: null, summary: "Based on your answers: oily.", recommendations: [] };
  return {
    id: "an-1",
    imageUrl: null,
    status: "COMPLETED",
    createdAt: "2026-10-02T09:00:00.000Z",
    startedAt: "2026-10-02T09:00:00.000Z",
    completedAt: "2026-10-02T09:00:01.000Z",
    result: {
      ...legacyFields,
      assessment: {
        method: "QUESTIONNAIRE",
        provenance: "QUESTIONNAIRE",
        questionnaireVersion: 1,
        completion: { status: "COMPLETE", missing: [] },
        carePath: "STANDARD",
        skinType: { status: "SELECTED", value: { id: "st-oily", code: "OILY", nameEn: "Oily", nameAr: "دهنية" } },
        sensitivity: { status: "UNKNOWN", value: null },
        concerns: { status: "SELECTED", values: [{ id: "sc-acne", code: "ACNE", nameEn: "Acne", nameAr: "حب الشباب" }] },
        goals: { status: "NOT_ANSWERED", values: [] },
        allergies: { status: "SELECTED", ingredients: [{ id: "in-1", nameEn: "Lanolin", nameAr: "لانولين" }], hasUnlisted: true },
        preferences: { currentRoutine: "BASIC", routineComplexity: null, textures: null, fragrance: null, productPreference: null },
        notices: [{ code: "NOT_MEDICAL", textEn: "This is general information, not medical advice.", textAr: "هذه معلومات عامة وليست نصيحة طبية." }],
        ...assessment,
      },
    },
    ...overrides,
  };
}

export function failedAnalysis(overrides: Partial<SkinAnalysis> = {}): SkinAnalysis {
  return { ...completedAnalysis(), id: "an-failed", status: "FAILED", result: null, ...overrides };
}

export function summaryOf({ id, imageUrl, status, createdAt }: SkinAnalysis): SkinAnalysisSummary {
  return { id, imageUrl, status, createdAt };
}

export function analysisPage(analyses: SkinAnalysis[]): SkinAnalysisPage {
  return {
    items: analyses.map(summaryOf),
    pagination: { page: 1, limit: 10, total: analyses.length, totalPages: analyses.length > 0 ? 1 : 0 },
  };
}

export const recommendation: Recommendation = {
  product: {
    id: "p-gel",
    name: "Oil Control Gel",
    slug: "oil-control-gel",
    shortDescription: "Light daily gel.",
    keyIngredient: "Niacinamide",
    sku: "CRV-GEL-50",
    brand: { id: "b-1", name: "CeraVe", slug: "cerave" },
    categories: [{ id: "c-1", name: "Moisturizers", slug: "moisturizers" }],
    primaryImage: "https://cdn.test/gel.jpg",
    price: 320,
    regularPrice: 400,
    salePrice: 320,
    compareAtPrice: 400,
    onSale: true,
    currency: "SAR",
    inStock: true,
    availableQuantity: 12,
    ratingAvg: 4.6,
    ratingCount: 9,
  },
  score: 92,
  reasons: ["Matches oily skin"],
};

export function recommendationsPage(items: Recommendation[] = [recommendation]): RecommendationsPage {
  return {
    items,
    basedOn: { skinProfile: true, skinAnalysis: false },
    pagination: { page: 1, limit: 8, total: items.length, totalPages: items.length > 0 ? 1 : 0 },
  };
}

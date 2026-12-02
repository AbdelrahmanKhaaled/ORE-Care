import type { Recommendation, RecommendationsPage, SkinAnalysis, SkinAnalysisPage, SkinAnalysisSummary } from "@/types/skin-analysis";

/** Shaped like a completed `POST /skin-analysis` answer from the backend's analyzer. */
export function completedAnalysis(overrides: Partial<SkinAnalysis> = {}): SkinAnalysis {
  return {
    id: "an-1",
    imageUrl: null,
    status: "COMPLETED",
    createdAt: "2026-10-02T09:00:00.000Z",
    startedAt: "2026-10-02T09:00:00.000Z",
    completedAt: "2026-10-02T09:00:01.000Z",
    result: {
      skinType: { id: "st-oily", code: "OILY", name: "Oily Skin" },
      concerns: [{ id: "sc-acne", code: "ACNE", name: "Acne & Blemishes" }],
      confidenceScore: 0.86,
      metrics: [
        { metric: "HYDRATION", score: 52 },
        { metric: "BRIGHTNESS", score: 71 },
        { metric: "PORES", score: 64 },
        { metric: "SENSITIVITY", score: 80 },
        { metric: "TEXTURE", score: 90 },
      ],
      headlineGoal: "Boost hydration",
      summary: "Your skin appears oily skin with signs of acne & blemishes.",
      recommendations: [],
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
  reasons: ["Matches your oily skin skin detected by skin analysis", "Targets acne & blemishes concern"],
};

export function recommendationsPage(items: Recommendation[] = [recommendation]): RecommendationsPage {
  return {
    items,
    basedOn: { skinProfile: true, skinAnalysis: true },
    pagination: { page: 1, limit: 8, total: items.length, totalPages: items.length > 0 ? 1 : 0 },
  };
}

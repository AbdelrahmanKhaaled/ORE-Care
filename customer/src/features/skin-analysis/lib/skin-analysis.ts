import type { SkinProfileSnapshot } from "@/features/skin-profile/lib/skin-profile";
import { isApiError } from "@/types/api-error";
import type { ProductListItem } from "@/types/catalog";
import type { RecommendedProduct, SkinAnalysis, SkinMetric } from "@/types/skin-analysis";

export const SKIN_ANALYSIS_PATH = "/account/skin-analysis";

/** Past analyses listed under the report. */
export const SKIN_ANALYSIS_HISTORY_LIMIT = 10;
export const RECOMMENDATION_LIMIT = 8;

/** Backend `SCORING_RULES.weakMetricThreshold`: scores below it are the areas to improve. */
export const FOCUS_SCORE_THRESHOLD = 60;

/** How long the analyzing screen stays up at least, so its steps can be read. */
export const MIN_ANALYZING_MS = 2400;

/** The checklist of the app's AI Analyzing screen. */
export const ANALYSIS_STEPS = ["Understanding your concerns", "Building your beauty profile", "Matching the best products"] as const;

export function skinAnalysisHref(id?: string): string {
  return id ? `${SKIN_ANALYSIS_PATH}?id=${encodeURIComponent(id)}` : SKIN_ANALYSIS_PATH;
}

/** Metric order and names, as the backend's `AiMetricType`. */
export const SKIN_METRICS: { metric: SkinMetric; label: string }[] = [
  { metric: "HYDRATION", label: "Hydration" },
  { metric: "BRIGHTNESS", label: "Brightness" },
  { metric: "PORES", label: "Pores" },
  { metric: "SENSITIVITY", label: "Sensitivity" },
  { metric: "TEXTURE", label: "Texture" },
];

export function metricLabel(metric: SkinMetric): string {
  return SKIN_METRICS.find((entry) => entry.metric === metric)?.label ?? metric;
}

export type AnalysisReadiness = { status: "missing" } | { status: "ready"; snapshot: SkinProfileSnapshot };

/** The backend analyses the saved skin profile, so a saved profile is all an analysis needs. */
export function analysisReadiness(snapshot: SkinProfileSnapshot | null): AnalysisReadiness {
  return snapshot ? { status: "ready", snapshot } : { status: "missing" };
}

export function confidencePercent(score: number): number {
  return Math.round(Math.min(1, Math.max(0, score)) * 100);
}

/** True when the skin profile was edited after the analysis ran, so its report reflects older answers. */
export function profileChangedSince(snapshot: SkinProfileSnapshot | null, analysis: SkinAnalysis): boolean {
  const analysedAt = analysis.completedAt ?? analysis.createdAt;
  if (!snapshot?.updatedAt) return false;
  return new Date(snapshot.updatedAt).getTime() > new Date(analysedAt).getTime();
}

export type StartAnalysisProblem = {
  message: string;
  /** The backend found no skin profile: reload it so the page offers to build one. */
  reloadProfile: boolean;
};

/** Customer-facing explanation of a rejected start (backend `skin-analysis.service.ts`); never the raw API message. */
export function startAnalysisProblem(error: unknown): StartAnalysisProblem {
  if (isApiError(error)) {
    if (error.status === 0) {
      return { message: "We couldn't reach ORÈ CARE. Check your connection and try again.", reloadProfile: false };
    }
    if (error.status === 400) {
      return { message: "Your skin profile is needed before we can analyse your skin.", reloadProfile: true };
    }
    if (error.status === 409) {
      return { message: "Another analysis is already starting. Please try again in a moment.", reloadProfile: false };
    }
  }
  return { message: "We couldn't run your skin analysis right now. Please try again.", reloadProfile: false };
}

/** A recommendation in the shape the shared `ProductCard` renders; recommendations carry no featured flag. */
export function toProductListItem(product: RecommendedProduct): ProductListItem {
  return {
    id: product.id,
    name: product.name,
    nameAr: null,
    nameEn: null,
    slug: product.slug,
    sku: product.sku,
    barcode: null,
    shortDescription: product.shortDescription,
    price: product.price,
    regularPrice: product.regularPrice,
    salePrice: product.salePrice,
    compareAtPrice: product.compareAtPrice,
    onSale: product.onSale,
    currency: product.currency,
    sizeValue: null,
    sizeUnit: null,
    inStock: product.inStock,
    availableQuantity: product.availableQuantity,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    isFeatured: false,
    brand: product.brand,
    categories: product.categories.map((category) => ({ ...category, nameAr: null, nameEn: null })),
    primaryImage: product.primaryImage,
  };
}

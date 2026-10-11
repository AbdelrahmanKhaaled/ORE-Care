/** Backend `AiSessionStatus`. */
export type SkinAnalysisStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

/** Backend `AiMetricType`. */
export type SkinMetric = "HYDRATION" | "BRIGHTNESS" | "PORES" | "SENSITIVITY" | "TEXTURE";

export interface SkinAnalysisLabel {
  id: string;
  code: string;
  name: string;
}

export interface SkinMetricScore {
  metric: SkinMetric;
  /** 0–100 */
  score: number;
}

export interface SkinAnalysisResult {
  skinType: SkinAnalysisLabel;
  concerns: SkinAnalysisLabel[];
  /** 0–1 */
  confidenceScore: number;
  metrics: SkinMetricScore[];
  headlineGoal: string | null;
  summary: string | null;
  /** Always empty: product recommendations come from `GET /recommendations`. */
  recommendations: [];
}

/** `GET /skin-analysis` item. */
export interface SkinAnalysisSummary {
  id: string;
  imageUrl: string | null;
  status: SkinAnalysisStatus;
  createdAt: string;
}

/** `GET /skin-analysis/:id` and `POST /skin-analysis`. */
export interface SkinAnalysis extends SkinAnalysisSummary {
  startedAt: string | null;
  completedAt: string | null;
  /** Only completed analyses carry a result. */
  result: SkinAnalysisResult | null;
}

export interface SkinAnalysisPage {
  items: SkinAnalysisSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface RecommendedProduct {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  keyIngredient: string | null;
  brand: { id: string; name: string; slug: string };
  categories: { id: string; name: string; slug: string }[];
  primaryImage: string | null;
  /** Lowest price among active variants. */
  minPrice: number;
  compareAtPrice: number | null;
  hasMultipleVariants: boolean;
  inStock: boolean;
  ratingAvg: number;
  ratingCount: number;
}

export interface Recommendation {
  product: RecommendedProduct;
  /** 0–100 match score. */
  score: number;
  reasons: string[];
}

/** `GET /recommendations` */
export interface RecommendationsPage {
  items: Recommendation[];
  basedOn: { skinProfile: boolean; skinAnalysis: boolean };
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

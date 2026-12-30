import type { AnswerKey, AnswerStatus, CareNotice, IngredientOption } from "@/types/skin-profile";

/** Backend `AiSessionStatus`. */
export type SkinAnalysisStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface SkinAnalysisLabel {
  id: string;
  code: string;
  nameEn: string;
  nameAr: string;
}

/** What the customer told us, as stored with this analysis. Nothing in it is measured or inferred. */
export interface SkinAssessment {
  method: "QUESTIONNAIRE";
  provenance: "QUESTIONNAIRE" | "EARLIER_FORM";
  questionnaireVersion: number | null;
  completion: { status: "INCOMPLETE" | "COMPLETE"; missing: AnswerKey[] };
  carePath: "STANDARD" | "GENERAL_CARE";
  skinType: { status: AnswerStatus; value: SkinAnalysisLabel | null };
  sensitivity: { status: AnswerStatus; value: string | null };
  concerns: { status: AnswerStatus; values: SkinAnalysisLabel[] };
  goals: { status: AnswerStatus; values: SkinAnalysisLabel[] };
  allergies: { status: AnswerStatus; ingredients: IngredientOption[]; hasUnlisted: boolean };
  preferences: {
    currentRoutine: string | null;
    routineComplexity: string | null;
    textures: string[] | null;
    fragrance: string | null;
    productPreference: string | null;
  };
  notices: CareNotice[];
}

/** The API also returns fields for older apps (`confidenceScore`, `metrics`, `summary`, …); this app only reads this one. */
export interface SkinAnalysisResult {
  assessment: SkinAssessment;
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
  sku: string | null;
  /** Null when INBUCO sent no brand. */
  brand: { id: string; name: string; slug: string } | null;
  categories: { id: string; name: string; slug: string }[];
  primaryImage: string | null;
  /** Current unit price (ERP price rule). */
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  inStock: boolean;
  /** Sellable stock (ERP stock minus local reservations). */
  availableQuantity: number;
  ratingAvg: number;
  ratingCount: number;
}

export interface Recommendation {
  product: RecommendedProduct;
  /** Ranking value, not a measure of how well a product suits someone; never shown. */
  score: number;
  reasons: string[];
}

/** `GET /recommendations` */
export interface RecommendationsPage {
  items: Recommendation[];
  /** `skinAnalysis` is always false: analyses never influence the ranking. */
  basedOn: { skinProfile: boolean; skinAnalysis: boolean };
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

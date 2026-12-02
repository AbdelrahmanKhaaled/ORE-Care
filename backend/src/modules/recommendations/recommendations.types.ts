import type { AiMetricType } from '../../generated/prisma/enums.js';

// -----------------------------------------------------------------------------
// Engine contract (rule-based today, replaceable by an AI provider later)
// -----------------------------------------------------------------------------

export interface SkinLabel {
  id: string;
  code: string;
  name: string;
}

export interface RecommendationSkinProfile {
  skinType: SkinLabel;
  concerns: SkinLabel[];
  goals: SkinLabel[];
}

export interface RecommendationAnalysis {
  skinType: SkinLabel | null;
  concerns: SkinLabel[];
  metrics: Array<{ metric: AiMetricType; score: number }>;
}

export interface RecommendationCandidate {
  productId: string;
  name: string;
  skinTypeIds: string[];
  concernIds: string[];
  goals: SkinLabel[];
  isFeatured: boolean;
  ratingAvg: number;
  purchaseCount: number;
}

export interface RecommendationEngineInput {
  profile: RecommendationSkinProfile;
  analysis: RecommendationAnalysis | null;
  products: RecommendationCandidate[];
}

export interface RankedRecommendation {
  productId: string;
  /** 0–100 match score. */
  score: number;
  reasons: string[];
}

export interface RecommendationProvider {
  generate(input: RecommendationEngineInput): RankedRecommendation[] | Promise<RankedRecommendation[]>;
}

/** Catalog ids/codes a candidate product must relate to at least one of. */
export interface CandidateTargets {
  skinTypeIds: string[];
  concernIds: string[];
  goalIds: string[];
  goalCodes: string[];
}

// -----------------------------------------------------------------------------
// API responses
// -----------------------------------------------------------------------------

export interface RecommendedProduct {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  sizeValue: number | null;
  sizeUnit: string | null;
  slug: string;
  shortDescription: string | null;
  keyIngredient: string | null;
  sku: string | null;
  /** Null when INBUCO sent no brand for the product. */
  brand: { id: string; name: string; slug: string } | null;
  categories: Array<{ id: string; name: string; nameAr: string | null; nameEn: string | null; slug: string }>;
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

export interface RecommendationItem {
  product: RecommendedProduct;
  score: number;
  reasons: string[];
}

export interface RecommendationsResponse {
  items: RecommendationItem[];
  basedOn: {
    skinProfile: boolean;
    skinAnalysis: boolean;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

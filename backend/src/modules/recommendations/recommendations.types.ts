// -----------------------------------------------------------------------------
// Engine contract (rule-based today, replaceable by an AI provider later)
// -----------------------------------------------------------------------------

export interface SkinLabel {
  id: string;
  code: string;
  name: string;
}

export interface RecommendationSkinProfile {
  /** Null when the customer is not sure or has not answered; the skin type is then left out of the ranking. */
  skinType: SkinLabel | null;
  concerns: SkinLabel[];
  goals: SkinLabel[];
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

/** Catalog ids a candidate product must relate to at least one of. */
export interface CandidateTargets {
  skinTypeIds: string[];
  concernIds: string[];
  goalIds: string[];
  /** Products recorded as containing (or possibly containing) one of these are left out. */
  allergenIds: string[];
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
    /** Always false: kept for existing clients. Skin analysis results never influence the ranking. */
    skinAnalysis: boolean;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

/** Admin side of recommendations: `docs/api/recommendations.md`. */
import type { PreviewProfile } from "./skin-routine";

export const SECTIONS = [
  "FOR_YOU", "COMPLETE_ROUTINE", "ROUTINE_PRODUCTS", "RECENTLY_VIEWED", "BUY_AGAIN", "POPULAR", "SIMILAR", "COMPLEMENTARY", "BOUGHT_TOGETHER", "ALSO_LIKE",
] as const;
export type Section = (typeof SECTIONS)[number];
export type Signal = "profile" | "similarity" | "behaviour" | "popularity" | "priority";

export interface RecommendationConfig {
  sections: Record<Section, boolean>;
  /** Together 100. */
  weights: Record<Signal, number>;
  eventPoints: { view: number; repeatedView: number; search: number; wishlist: number; cart: number; positiveRating: number; purchase: number };
  halfLifeDays: { browsing: number; intent: number; purchase: number };
  notInterestedDays: number;
  popularityWindowDays: number;
  boughtTogether: { minOrders: number; minCustomers: number; minLift: number };
  limits: { candidates: number; itemsPerSection: number };
  retention: { days: number; deleteExpired: boolean };
}

/** `GET /admin/recommendations/settings` */
export interface RecommendationSettings {
  /** 0 until the settings are saved for the first time. */
  version: number;
  config: RecommendationConfig;
  defaults: RecommendationConfig;
  limits: { maxPriorityWeight: number };
  updatedAt: string | null;
  updatedBy: { id: string; fullName: string } | null;
}

/** `GET /admin/recommendations/status` */
export interface RecommendationStatus {
  released: boolean;
  refresh: { lastRefreshAt: string | null; running: boolean; nextRunAt: string | null; lastError: string | null; productsWithTotals: number; boughtTogetherPairs: number };
  usage: { days: number; purchaseAttributionDays: number; sections: Array<{ section: Section; impressions: number; clicks: number; cartAdds: number; purchases: number }> };
}

export type PreviewExclusion =
  | "PRODUCT_UNAVAILABLE" | "RECOMMENDATION_DISABLED" | "NOT_CLASSIFIED" | "DATA_NOT_APPROVED" | "ALLERGY_INFORMATION_INSUFFICIENT" | "CONTAINS_DECLARED_ALLERGEN" | "ALLERGENS_NOT_KNOWN"
  | "SKIN_TYPE_NOT_SUITABLE" | "NOT_FOR_SENSITIVE_SKIN" | "GENERAL_CARE_NOT_CONFIRMED";

export interface PreviewActivity { viewed: string[]; wishlisted: string[]; purchased: string[]; notInterested: string[] }
export interface RecommendationPreviewInput {
  config?: RecommendationConfig;
  viewer?: "CUSTOMER" | "GUEST";
  /** Null for a customer without a skin profile. */
  profile: PreviewProfile | null;
  activity: PreviewActivity;
}
type ProductName = { id: string; name: string; nameAr: string | null; nameEn: string | null; sku: string | null };
type Explained = { code: string; textEn: string; textAr: string };
export interface RecommendationPreview {
  synthetic: true;
  viewer: { state: "SIGN_IN" | "OFF" | "ON"; profileUsed: boolean; activityUsed: boolean };
  /** Null while unsaved settings are tried. */
  settingsVersion: number | null;
  limits: { candidates: number; itemsPerSection: number; rowsShown: number };
  missing: Array<"NOT_SIGNED_IN" | "PERMISSION_DECLINED" | "NO_PROFILE" | "AGE_RESTRICTED" | "ALLERGIES_UNKNOWN" | "NO_ACTIVITY">;
  fallback: boolean;
  excludedByReason: Array<{ code: PreviewExclusion; count: number }>;
  weights: Record<Signal, number>;
  result: { titleEn: string; titleAr: string; basis: string; personalized: boolean; items: Array<{ product: ProductName; reasons: Explained[] }> } | null;
  candidates: Array<{ product: ProductName; score: number; signals: Record<Signal, number>; reasons: Explained[] }>;
  candidateCount: number;
  excluded: Array<{ product: ProductName; reasons: PreviewExclusion[] }>;
  excludedCount: number;
}

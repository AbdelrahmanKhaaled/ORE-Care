import type { ProductListItem } from "@/types/catalog";
import type { Explained } from "@/types/routine";

/** Whether what a customer does in the shop may be used for them. `AGE_RESTRICTED`: under 18, or the age is not known. */
export type ActivityPermission = "ALLOWED" | "AGE_RESTRICTED" | "NOT_ALLOWED" | "NOTICE_OUTDATED";

/** Sections of recommendations: `docs/api/recommendations.md`. */
export type SectionKey =
  | "FOR_YOU" | "COMPLETE_ROUTINE" | "ROUTINE_PRODUCTS" | "RECENTLY_VIEWED" | "BUY_AGAIN" | "POPULAR" | "SIMILAR" | "COMPLEMENTARY" | "BOUGHT_TOGETHER" | "ALSO_LIKE";

export interface RecommendationSection {
  section: SectionKey;
  /** Sent back with impressions and clicks. Belongs to this customer and expires after a day. */
  contextId: string;
  titleEn: string;
  titleAr: string;
  personalized: boolean;
  note: Explained | null;
  items: Array<{ product: ProductListItem; reasons: Explained[]; isOwned?: boolean }>;
}

export interface RecommendationSections {
  /** Whether this visitor gets personal suggestions, and if not, why. */
  personalization: "ON" | "OFF" | "SIGN_IN" | "NOT_AVAILABLE";
  /** Whether what the customer does in the shop is used. Null for visitors. */
  activity: ActivityPermission | null;
  sections: RecommendationSection[];
}

export type RecommendationEvent =
  | { type: "PRODUCT_VIEW"; productId: string; source?: "SEARCH" | "OTHER" }
  | { type: "IMPRESSION"; contextId: string }
  | { type: "CLICK"; contextId: string; productId: string };

/** `GET /features`: what has been released to customers. */
export interface Features {
  skinRoutine: boolean;
  personalizedRecommendations: boolean;
}

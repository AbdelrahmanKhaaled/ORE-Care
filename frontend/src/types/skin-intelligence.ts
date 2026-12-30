/** Dashboard side of skin intelligence as a whole: `docs/api/skin-intelligence-admin.md`. */
import type { Section } from "./recommendations";

export type GateCode =
  | "MOBILE_INTEGRATION" | "PRIVACY_NOTICE" | "AGE_AND_GUARDIAN_POLICY" | "EXISTING_CUSTOMER_PERMISSION" | "RETENTION_PERIOD" | "ARABIC_REVIEW" | "MARKETING_REVIEW"
  | "PRODUCTION_COPY_REHEARSAL" | "DEPLOYMENT_AND_ROLLBACK_PLAN" | "RELEASE_AUTHORISATION";
export type MeasuredGate = "APPROVED_ROUTINE_PRODUCTS" | "NO_OUTDATED_APPROVALS" | "TOTALS_UP_TO_DATE";
export type AlwaysOn = "GENERAL_SECTIONS" | "BEST_SELLER_ORDER" | "OLDER_RECOMMENDATIONS_ENDPOINT" | "TOTALS_REFRESH" | "SECTION_USE_COUNTING";

/** `GET /admin/skin-intelligence/overview` */
export interface IntelligenceOverview {
  countedAt: string;
  catalogue: Record<
    | "total" | "active" | "classified" | "faceSkincare" | "complete" | "pendingReview" | "approved" | "needsRevision" | "draft" | "withdrawn" | "withdrawnByErp" | "withdrawnBySharedData"
    | "routineEligible" | "recommendationEligible" | "missingIngredients" | "missingCompatibility" | "approvedRules",
    number
  >;
  release: {
    skinRoutine: boolean;
    personalizedRecommendations: boolean;
    alwaysOn: AlwaysOn[];
    gates: { measured: Array<{ code: MeasuredGate; met: boolean; value: number | null }>; owner: Array<{ code: GateCode }> };
  };
  refresh: { lastRefreshAt: string | null; nextRunAt: string | null; stale: boolean; running: boolean };
  retention: { days: number; deletesExpired: boolean };
}

/** Whole UTC days, both included. */
export interface DateRange { from: string; to: string }
export interface Period extends DateRange { interval: "day" | "week"; timezone: "UTC" }
/** Null: before anything was recorded. */
export type SeriesPoint<K extends string> = { start: string } & Record<K, number | null>;
/** A null count is a group too small to show. */
export type Counted<K extends string, V = string> = { [key in K]: V } & { count: number | null };

export interface SectionUse {
  views: number; clickedViews: number; clicks: number; productImpressions: number; cartAdds: number; orders: number; items: number; units: number; revenue: number;
  viewClickRate: number | null; productClickRate: number | null; cartAddRate: number | null;
}
/** `GET /admin/skin-intelligence/analytics/recommendations` */
export interface RecommendationAnalytics {
  period: Period;
  currency: string;
  availableFrom: string | null;
  freshness: { lastRefreshAt: string | null; stale: boolean; recalculatedDays: number };
  attribution: { cartHours: number; orderDays: number; rule: "LAST_CLICK_SAME_PRODUCT" };
  totals: SectionUse;
  audiences: Array<SectionUse & { audience: "PERSONAL" | "GENERAL" | "UNKNOWN" }>;
  sections: Array<SectionUse & { section: Section; personal: SectionUse; general: SectionUse; answers: { shown: number; bases: Record<string, number>; omitted: Record<string, number> } | null }>;
  series: Array<SeriesPoint<"views" | "clicks" | "orders" | "revenue">>;
  answers: { availableFrom: string | null; forYou: { requests: number; personal: number; general: number; omitted: number; generalShare: number | null }; exclusions: Counted<"reason">[] };
  notInterested: number;
  coverage: { activeProducts: number; productsWithSales: number; productsBoughtTogether: number; boughtTogetherShare: number | null; boughtTogetherLinks: number; popularityRefreshedAt: string | null };
}
export interface RecommendedProducts {
  items: Array<{ product: { id: string; name: string; nameAr: string | null; nameEn: string | null; sku: string | null }; impressions: number; clicks: number; clickRate: number | null; cartAdds: number; purchases: number }>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
/** `GET /admin/skin-intelligence/analytics/routines` */
export interface RoutineAnalytics {
  period: Period;
  requests: { availableFrom: string | null; attempts: number; repeated: number; succeeded: number; successRate: number | null; outcomes: Array<{ outcome: string; count: number }>; blockedBy: Counted<"reason">[] };
  saved: {
    availableFrom: string | null; total: number; customers: number; made: number; regenerated: number; replacements: number; complete: number; partial: number; basic: number; full: number;
    periods: Array<{ period: "MORNING" | "NIGHT"; routines: number; withProducts: number; requiredSteps: number; filledSteps: number; filledShare: number | null }>;
  };
  series: Array<SeriesPoint<"made" | "replacements">>;
  cart: { availableFrom: string | null; productsAdded: number };
  reminders: { availableFrom: string | null; sent: number; failed: number; outcomes: Array<{ outcome: string; count: number }> };
  current: { active: number; withReminders: number; stale: number; staleBecause: Counted<"reason">[] };
}
/** `GET /admin/skin-intelligence/analytics/questionnaire` */
export interface QuestionnaireAnalytics {
  period: Period;
  smallCohort: number;
  submitted: { availableFrom: string | null; submissions: number; customers: number; firstTime: number; updates: number };
  series: Array<SeriesPoint<"submissions">>;
  unavailable: Array<{ metric: "STARTED" | "COMPLETION_RATE" | "ABANDONMENT_BY_STEP"; reason: "NOT_RECORDED" }>;
  current: {
    profiles: number; complete: number | null; completeShare: number | null;
    versions: Counted<"version", number | null>[];
    missing: Counted<"question", "ageRange" | "skinType" | "sensitivity" | "concerns" | "allergies">[];
    permission: Counted<"status", "GRANTED" | "DECLINED" | "NOT_ASKED">[];
  };
}

export type OwnJobType = "RECOMMENDATION_REFRESH" | "ROUTINE_REMINDER";
export type JobStatus = "PENDING" | "PROCESSING" | "SUCCEEDED" | "DEAD" | "CANCELLED";
export type Attention = "JOBS_PAUSED" | "TOTALS_STALE" | "REFRESH_FAILING" | "JOBS_FAILED" | "JOBS_OVERDUE";
/** `GET /admin/skin-intelligence/health` */
export interface IntelligenceHealth {
  checkedAt: string;
  attention: Attention[];
  features: { skinRoutine: boolean; personalizedRecommendations: boolean };
  refresh: {
    lastRefreshAt: string | null; stale: boolean; durationMs: number | null; steps: Record<string, number> | null; failuresSince: number; lastFailureAt: string | null; running: boolean; interrupted: boolean;
    nextRunAt: string | null; productsWithTotals: number; boughtTogetherPairs: number; failed: boolean;
  };
  queues: Array<{ type: OwnJobType; waiting: number; running: number; done: number; failed: number; cancelled: number; overdue: number; interrupted: number }>;
  reminders: { nextAt: string | null };
  analytics: { sectionsComputedAt: string | null; sectionsLastDay: string | null; countersUpdatedAt: string | null };
  worker: { paused: boolean; polling: boolean };
}
export interface IntelligenceJob { id: string; type: OwnJobType; status: JobStatus; runAt: string; attempts: number; maxAttempts: number; note: string | null; retryable: boolean; updatedAt: string; completedAt: string | null }

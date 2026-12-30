/** Shapes of `/admin/product-intelligence/*`. Intelligence is ORÈ CARE data: it is never sent to or read from INBUCO. */

export type CareClass = "UNCLASSIFIED" | "FACE_SKINCARE" | "BODY_CARE" | "HAIR_CARE" | "OTHER";
export type UsageFrequency = "DAILY" | "EVERY_OTHER_DAY" | "WEEKLY_LIMIT" | "AS_NEEDED";
export type IngredientsDeclaration = "NOT_PROVIDED" | "PARTIAL" | "COMPLETE";
export type AllergenDeclaration = "NOT_PROVIDED" | "NONE_DECLARED" | "DECLARED";
export type AllergenPresence = "CONTAINS" | "MAY_CONTAIN";
export type SensitiveSkin = "UNKNOWN" | "SUITABLE" | "NOT_SUITABLE";
export type RestrictionStatus = "NOT_REVIEWED" | "NONE" | "HAS_RESTRICTIONS";
export type ReviewStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "NEEDS_REVISION";
export type HistoryEventType = "UPDATED" | "SUBMITTED" | "APPROVED" | "REVISION_REQUESTED" | "INVALIDATED";
export type RuleScope = "SAME_ROUTINE" | "SAME_PERIOD" | "SKIN_TYPE";
export type RuleEffect = "BLOCK" | "WARN" | "ALLOW";
export type RuleStatus = "DRAFT" | "APPROVED";
/** UNKNOWN means no approved rule covers the pair; it never means "compatible". */
export type CompatibilityOutcome = RuleEffect | "UNKNOWN";

export type MissingField =
  | "CLASSIFICATION"
  | "ROUTINE_STEP"
  | "USAGE_PERIOD"
  | "USAGE_FREQUENCY"
  | "INSTRUCTIONS_AR"
  | "INSTRUCTIONS_EN"
  | "INGREDIENTS"
  | "ALLERGENS"
  | "SKIN_TYPES"
  | "SENSITIVE_SKIN"
  | "RESTRICTIONS"
  | "CONCERNS_OR_GOALS";

export type RoutineReason =
  | "PRODUCT_NOT_FOUND"
  | "PRODUCT_INACTIVE"
  | "NOT_CLASSIFIED"
  | "NOT_FACE_SKINCARE"
  | "ROUTINE_DISABLED"
  | "METADATA_INCOMPLETE"
  | "INVALID_USAGE_CONFIGURATION"
  | "STEP_INACTIVE"
  | "NOT_APPROVED"
  | "APPROVAL_STALE"
  | "BLOCKED_FOR_ALL_SKIN_TYPES";
export type RecommendationReason = "PRODUCT_INACTIVE" | "RECOMMENDATION_DISABLED";

export interface IntelligenceState {
  careClass: CareClass;
  routineStepId: string | null;
  /** Null means "not answered yet", which is different from "no". */
  useMorning: boolean | null;
  useEvening: boolean | null;
  usageFrequency: UsageFrequency | null;
  maxUsesPerWeek: number | null;
  instructionsAr: string | null;
  instructionsEn: string | null;
  applicationNotesAr: string | null;
  applicationNotesEn: string | null;
  ingredientsDeclaration: IngredientsDeclaration;
  ingredientsSource: string | null;
  allergenDeclaration: AllergenDeclaration;
  sensitiveSkin: SensitiveSkin;
  /** Whether the product may be offered to customers under 18 or of unknown age. */
  generalCare: SensitiveSkin;
  restrictionStatus: RestrictionStatus;
  warningsAr: string | null;
  warningsEn: string | null;
  routineEnabled: boolean;
  recommendationEnabled: boolean;
  adminPriority: number;
  skinTypeIds: string[];
  skinConcernIds: string[];
  beautyGoalIds: string[];
  ingredients: Array<{ ingredientId: string; isKey: boolean }>;
  allergens: Array<{ ingredientId: string; presence: AllergenPresence }>;
}

export type IntelligenceField = keyof IntelligenceState;

/** Something with an English name and usually an Arabic one. */
export interface Named {
  id: string;
  nameEn: string;
  nameAr: string | null;
}
export interface CodedOption extends Named {
  code: string;
}

export interface RoutineStep extends CodedOption {
  version: number;
  sortOrder: number;
  defaultMorning: boolean;
  defaultEvening: boolean;
  isCore: boolean;
  isActive: boolean;
}

export interface IntelligenceOptions {
  skinTypes: CodedOption[];
  skinConcerns: CodedOption[];
  beautyGoals: CodedOption[];
  routineSteps: RoutineStep[];
  ingredientGroups: CodedOption[];
  templates: Array<{ id: string; name: string; description: string | null }>;
}

export interface ProductRef {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  sku: string | null;
  status: string;
}

export interface CompletenessPart {
  /** 0–100; null when it does not apply to this kind of product. */
  percent: number | null;
  missing: MissingField[];
}

export interface RelatedProduct {
  product: ProductRef;
  priority: number;
  isActive: boolean;
  compatibility: {
    sameRoutine: CompatibilityOutcome;
    samePeriod: CompatibilityOutcome;
    ruleIds: string[];
    reasons: Array<{ ruleId: string; effect: RuleEffect; scope: RuleScope; reasonAr: string | null; reasonEn: string }>;
  };
}

export interface Actor {
  id: string;
  fullName: string;
}

export interface ProductIntelligence {
  product: ProductRef & { legacyIngredients: string | null; legacyHowToUse: string | null };
  intelligence: IntelligenceState;
  labels: {
    routineStep: (CodedOption & { isActive: boolean }) | null;
    skinTypes: CodedOption[];
    skinConcerns: CodedOption[];
    beautyGoals: CodedOption[];
    ingredients: Array<Named & { isActive: boolean; isAllergen: boolean }>;
    allergens: Array<Named & { isActive: boolean; isAllergen: boolean }>;
  };
  ingredientsReview: "NOT_PROVIDED" | "PROVIDED_NOT_REVIEWED" | "REVIEWED_APPROVED";
  completeness: { routine: CompletenessPart; recommendation: CompletenessPart };
  eligibility: {
    routine: { eligible: boolean; reasons: RoutineReason[]; blockedSkinTypeIds: string[] };
    recommendation: { eligible: boolean; reasons: RecommendationReason[] };
  };
  review: {
    status: ReviewStatus;
    version: number;
    approvalCurrent: boolean;
    safetyVersion: number;
    approvedVersion: number | null;
    note: string | null;
    reviewedAt: string | null;
    reviewedBy: Actor | null;
    createdAt: string | null;
    createdBy: Actor | null;
    updatedAt: string | null;
    updatedBy: Actor | null;
  };
  applicableRules: Array<{
    id: string;
    scope: RuleScope;
    effect: RuleEffect;
    left: Named | null;
    right: Named | null;
    skinType: Named | null;
    reasonAr: string | null;
    reasonEn: string;
  }>;
  relations: { similar: RelatedProduct[]; complementary: RelatedProduct[] };
}

export interface IntelligenceSummary {
  productId: string;
  careClass: CareClass;
  reviewStatus: ReviewStatus;
  version: number;
  routineCompleteness: number | null;
  recommendationCompleteness: number | null;
  missingFields: MissingField[];
  routineEligibility: { eligible: boolean; reasons: RoutineReason[] };
  recommendationEligibility: { eligible: boolean; reasons: RecommendationReason[] };
  /** What ended the last approval, until it is approved again. */
  approvalWithdrawnBy: ApprovalWithdrawal | null;
  reviewNote: string | null;
}

export type ApprovalWithdrawal = "ERP_IDENTITY" | "SHARED_DATA" | "PRODUCT_EDIT";
export type ExclusionFilter =
  | "PRODUCT_INACTIVE" | "NOT_CLASSIFIED" | "NOT_FACE_SKINCARE" | "ROUTINE_DISABLED" | "METADATA_INCOMPLETE" | "STEP_INACTIVE" | "NOT_APPROVED" | "NOT_APPROVED_SKINCARE" | "RECOMMENDATION_DISABLED";

export interface HistoryEvent {
  id: string;
  type: HistoryEventType;
  version: number;
  fromStatus: ReviewStatus | null;
  toStatus: ReviewStatus;
  changedFields: string[];
  note: string | null;
  actor: Actor | null;
  createdAt: string;
}

/** Extra filters of `GET /admin/products`. */
export interface IntelligenceListFilters {
  careClass?: CareClass;
  completeness?: "NOT_STARTED" | "INCOMPLETE" | "COMPLETE";
  reviewStatus?: ReviewStatus;
  routineEligibility?: "ELIGIBLE" | "NOT_ELIGIBLE";
  recommendationEligibility?: "ELIGIBLE" | "NOT_ELIGIBLE";
  missingField?: MissingField;
  skinTypeId?: string;
  routineStepId?: string;
  withdrawnBy?: "ANY" | ApprovalWithdrawal;
  excludedBecause?: ExclusionFilter;
}

// ---- bulk ----

export type BulkOp = "SET" | "CLEAR" | "ADD" | "REMOVE" | "REPLACE";
export interface BulkOperation {
  op: BulkOp;
  field: IntelligenceField;
  value?: unknown;
}
export type FillMode = "FILL_EMPTY" | "OVERWRITE";
export type ChangeSource =
  | { type: "OPERATIONS"; operations: BulkOperation[] }
  | { type: "TEMPLATE"; templateId: string; mode: FillMode }
  | { type: "PRODUCT"; productId: string; mode: FillMode; includeProductFacts: boolean };

export interface BulkPreviewItem {
  productId: string;
  name: string | null;
  expectedVersion: number;
  changes: Array<{ field: IntelligenceField; before: unknown; after: unknown }>;
  problems: Array<{ path: string; message: string }>;
  withdrawsApproval: boolean;
  missingFields: MissingField[];
}
export interface BulkPreview {
  items: BulkPreviewItem[];
  summary: { selected: number; willChange: number; unchanged: number; withProblems: number; approvalsWithdrawn: number };
}
export interface BulkResult {
  results: Array<{
    productId: string;
    status: "UPDATED" | "UNCHANGED" | "FAILED";
    changedFields: IntelligenceField[];
    error: { code: string; message: string; details?: unknown } | null;
  }>;
  summary: { selected: number; updated: number; unchanged: number; failed: number };
}

// ---- library ----

export interface Ingredient extends Named {
  version: number;
  aliases: string[];
  groups: Array<CodedOption & { isActive: boolean }>;
  isAllergen: boolean;
  warningAr: string | null;
  warningEn: string | null;
  sourceReference: string | null;
  isActive: boolean;
  productCount: number;
}
export interface IngredientInput {
  nameEn: string;
  nameAr: string | null;
  aliases: string[];
  groupIds: string[];
  isAllergen: boolean;
  warningAr: string | null;
  warningEn: string | null;
  sourceReference: string | null;
  isActive: boolean;
}

export interface IngredientGroup extends CodedOption {
  version: number;
  nameAr: string;
  isActive: boolean;
  ingredients: Array<Named & { isActive: boolean }>;
}
export interface IngredientGroupInput {
  code?: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  ingredientIds: string[];
}

export interface RoutineStepInput {
  code?: string;
  nameEn: string;
  nameAr: string;
  sortOrder: number;
  defaultMorning: boolean;
  defaultEvening: boolean;
  isActive: boolean;
}

export type RuleSide = Named & { type: "INGREDIENT" | "GROUP" };
export interface CompatibilityRule {
  id: string;
  scope: RuleScope;
  effect: RuleEffect;
  left: RuleSide;
  right: RuleSide | null;
  skinType: CodedOption | null;
  reasonAr: string | null;
  reasonEn: string;
  sourceReference: string | null;
  status: RuleStatus;
  isActive: boolean;
  version: number;
  approvedBy: Actor | null;
  approvedAt: string | null;
}
export interface RuleContentInput {
  effect: RuleEffect;
  reasonEn: string;
  reasonAr: string | null;
  sourceReference: string | null;
  isActive: boolean;
}
export interface RuleInput extends RuleContentInput {
  scope: RuleScope;
  left: { type: "INGREDIENT" | "GROUP"; id: string };
  right: { type: "INGREDIENT" | "GROUP"; id: string } | null;
  skinTypeId: string | null;
}
export type RuleImpact = { impact: { affected: number; approvalsWithdrawn: number } };

export interface IntelligenceTemplate {
  id: string;
  name: string;
  description: string | null;
  fields: Partial<IntelligenceState>;
  isActive: boolean;
  version: number;
}
export interface TemplateInput {
  name: string;
  description: string | null;
  isActive: boolean;
  fields: Partial<IntelligenceState>;
}

export type TaxonomyKind = "skin-types" | "skin-concerns" | "beauty-goals";
export interface TaxonomyOption extends CodedOption {
  version: number;
  descriptionAr: string | null;
  descriptionEn: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  /** Older options that now count as this one. */
  mergedOptions: Array<{ id: string; code: string; name: string }>;
}
export interface TaxonomyInput {
  code?: string;
  nameEn: string;
  nameAr: string | null;
  descriptionEn?: string | null;
  descriptionAr?: string | null;
  sortOrder: number;
  isActive: boolean;
}

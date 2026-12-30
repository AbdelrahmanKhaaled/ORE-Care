import type {
  AllergenDeclaration,
  AllergenPresence,
  CompatibilityEffect,
  CompatibilityScope,
  IngredientsDeclaration,
  ProductCareClass,
  RestrictionStatus,
  SensitiveSkinStatus,
  UsageFrequency,
} from '../../generated/prisma/enums.js';

/** Everything an admin can edit about a product's intelligence, in one flat, comparable shape. */
export interface IntelligenceState {
  careClass: ProductCareClass;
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
  sensitiveSkin: SensitiveSkinStatus;
  /** For customers under 18 or of unknown age. Not needed for an approval; UNKNOWN keeps the product out of their routines. */
  generalCare: SensitiveSkinStatus;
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
export type IntelligencePatch = Partial<IntelligenceState>;

export type MissingField =
  | 'CLASSIFICATION'
  | 'ROUTINE_STEP'
  | 'USAGE_PERIOD'
  | 'USAGE_FREQUENCY'
  | 'INSTRUCTIONS_AR'
  | 'INSTRUCTIONS_EN'
  | 'INGREDIENTS'
  | 'ALLERGENS'
  | 'SKIN_TYPES'
  | 'SENSITIVE_SKIN'
  | 'RESTRICTIONS'
  | 'CONCERNS_OR_GOALS';

export interface CompletenessPart {
  /** 0–100; null when it does not apply to this kind of product. */
  percent: number | null;
  missing: MissingField[];
}

export interface Completeness {
  routine: CompletenessPart;
  recommendation: CompletenessPart;
  /** Every missing field once, whichever part needs it. */
  missing: MissingField[];
}

export type RoutineIneligibilityReason =
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_INACTIVE'
  | 'NOT_CLASSIFIED'
  | 'NOT_FACE_SKINCARE'
  | 'ROUTINE_DISABLED'
  | 'METADATA_INCOMPLETE'
  | 'INVALID_USAGE_CONFIGURATION'
  | 'STEP_INACTIVE'
  | 'NOT_APPROVED'
  | 'APPROVAL_STALE'
  | 'BLOCKED_FOR_ALL_SKIN_TYPES';

export type RecommendationIneligibilityReason = 'PRODUCT_INACTIVE' | 'RECOMMENDATION_DISABLED';

export interface Eligibility<TReason extends string> {
  eligible: boolean;
  reasons: TReason[];
}

export interface RoutineEligibility extends Eligibility<RoutineIneligibilityReason> {
  productId: string;
  /** Skin types an approved rule blocks for this product, even when the product is otherwise eligible. */
  blockedSkinTypeIds: string[];
}

/** Everything a routine needs to know about one product, read together with its eligibility. */
export interface RoutineIntelligence extends RoutineEligibility {
  state: IntelligenceState;
  step: { id: string; code: string } | null;
  version: number;
  /** Changes with everything that can affect safe use, including product identity and shared rules. */
  safetyVersion: number;
  composition: ProductComposition;
}

/** One approved, active rule reduced to what matching needs. */
export interface ActiveRule {
  id: string;
  scope: CompatibilityScope;
  effect: CompatibilityEffect;
  left: RuleSubject;
  right: RuleSubject | null;
  skinTypeId: string | null;
  reasonAr: string | null;
  reasonEn: string;
}

export interface RuleSubject {
  type: 'INGREDIENT' | 'GROUP';
  id: string;
}

/** The ingredient and group ids a product contains. */
export interface ProductComposition {
  ingredientIds: Set<string>;
  groupIds: Set<string>;
}

/** UNKNOWN means no approved rule covers the pair. It must never be read as "compatible". */
export type CompatibilityOutcome = CompatibilityEffect | 'UNKNOWN';

export interface PairCompatibility {
  sameRoutine: CompatibilityOutcome;
  samePeriod: CompatibilityOutcome;
  ruleIds: string[];
}

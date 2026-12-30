/** Admin side of skin routines: `docs/api/skin-routine.md`. */

export type StepRequirement = "REQUIRED" | "OPTIONAL" | "OFF";
export interface RoutineTemplateStep {
  code: string;
  basic: StepRequirement;
  complete: StepRequirement;
  /** Offered to customers under 18 or of unknown age. */
  generalCare: boolean;
  descriptionEn: string | null;
  descriptionAr: string | null;
}
export interface RoutineTemplatePeriod {
  titleEn: string;
  titleAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  /** In order of use. */
  steps: RoutineTemplateStep[];
}
export interface RoutineTemplate {
  morning: RoutineTemplatePeriod;
  evening: RoutineTemplatePeriod;
}

export interface RoutineStepOption {
  code: string;
  nameEn: string;
  nameAr: string;
  sortOrder: number;
  isCore: boolean;
  isActive: boolean;
  /** Halves of the day the step is meant for. */
  morning: boolean;
  evening: boolean;
}

type Person = { id: string; fullName: string } | null;
export interface RoutineTemplateVersion {
  version: number;
  note: string | null;
  createdAt: string | null;
  createdBy: Person;
}

export type ScoreSignal = "skinType" | "concerns" | "ingredients" | "preferences" | "budget" | "priority";
/** `GET /admin/skin-routine/template` */
export interface RoutineTemplateState {
  current: RoutineTemplateVersion & { config: RoutineTemplate };
  steps: RoutineStepOption[];
  limits: { stepsPerPeriod: number; requiredSteps: number };
  weights: Record<ScoreSignal, number>;
}

/** A made-up customer. */
export interface PreviewProfile {
  ageRange: "UNDER_18" | "AGE_18_25" | "AGE_25_35" | "AGE_35_PLUS" | null;
  skinTypeId: string | null;
  sensitivity: "LOW" | "MODERATE" | "HIGH" | "NOT_SURE";
  concernIds: string[];
  goalIds: string[];
  allergyIngredientIds: string[];
  complexity: "BASIC" | "COMPLETE";
  budget: number | null;
  /** The customer does not know what they are allergic to. */
  allergiesUnknown?: boolean;
  personalization?: "GRANTED" | "DECLINED" | "NOT_SET";
}

export type ExclusionReason =
  | "PRODUCT_UNAVAILABLE"
  | "PRODUCT_NOT_FOR_ROUTINES"
  | "PRODUCT_DATA_INCOMPLETE"
  | "PRODUCT_NOT_APPROVED"
  | "PRODUCT_APPROVAL_OUTDATED"
  | "CONTAINS_DECLARED_ALLERGEN"
  | "SKIN_TYPE_NOT_SUITABLE"
  | "NOT_FOR_SENSITIVE_SKIN"
  | "GENERAL_CARE_NOT_CONFIRMED"
  | "OUT_OF_STOCK";

type Explained = { code: string; textEn: string; textAr: string };
type ProductName = { id: string; name: string; nameAr: string | null; nameEn: string | null; sku: string | null };
export interface RoutinePreview {
  synthetic: true;
  limits: { candidatesPerStep: number };
  /** Why this customer would be refused before any product is looked at. */
  blockedBy: Explained[];
  outcome: "COMPLETE" | "PARTIAL" | "NO_ELIGIBLE_PRODUCTS" | "BLOCKED";
  /** Null when unsaved changes were tried. */
  templateVersion: number | null;
  complexity: "BASIC" | "COMPLETE";
  carePath: "STANDARD" | "GENERAL_CARE";
  estimatedCost: number;
  currency: string;
  /** More approved products exist for a step than one generation looks at. */
  truncated: boolean;
  steps: Array<{
    period: "MORNING" | "NIGHT";
    code: string;
    nameEn: string;
    nameAr: string;
    isRequired: boolean;
    selected: { product: ProductName; reasons: Explained[]; cautions: Array<{ textEn: string; textAr: string | null }> } | null;
    gap: Explained | null;
    /** Products that passed every check, best first. */
    candidates: Array<{ product: ProductName; score: number; signals: Record<ScoreSignal, number | null> }>;
    excluded: Array<{ product: ProductName; reasons: ExclusionReason[] }>;
  }>;
}

/** `GET /admin/skin-routine/coverage`: counts of approved product data, never of customers. */
export interface RoutineCoverage {
  templateVersion: number;
  structures: Array<{
    complexity: "BASIC" | "COMPLETE"; carePath: "STANDARD" | "GENERAL_CARE";
    slots: Array<{ period: "MORNING" | "NIGHT"; code: string; required: boolean; ready: number }>;
    /** Required steps without a single approved product in stock. */
    gaps: Array<{ period: "MORNING" | "NIGHT"; code: string }>;
  }>;
  steps: Array<{
    code: string; nameEn: string; nameAr: string; isCore: boolean;
    classified: number; incomplete: number; switchedOff: number; draft: number; pendingReview: number; needsRevision: number;
    ready: number; morning: number; evening: number; readyInStock: number; sensitiveSkin: number; generalCare: number;
    skinTypes: Array<{ id: string; ready: number }>;
  }>;
  skinTypes: Array<{ id: string; name: string; nameEn: string | null; nameAr: string | null; missingCoreSteps: string[] }>;
  /** Pairs of products for different core steps. */
  combinations: { checked: number; confirmed: number; withWarning: number; blocked: number; noRule: number };
  truncated: boolean;
}

export interface RoutineConfig { changesPerDay: number; reminderMaxDelayMinutes: number }
/** `GET /admin/skin-routine/settings` */
export interface RoutineSettings {
  version: number;
  config: RoutineConfig;
  defaults: RoutineConfig;
  updatedAt: string | null;
  updatedBy: Person;
}

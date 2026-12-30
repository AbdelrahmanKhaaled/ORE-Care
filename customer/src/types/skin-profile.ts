/** Skin questionnaire and profile: `docs/api/skin-profile.md`, version 2 endpoints. */

import type { ActivityPermission } from "@/types/recommendations";

export type QuestionKey =
  | "ageRange" | "skinType" | "sensitivity" | "concerns" | "goals" | "allergies" | "currentRoutine" | "ownedProducts"
  | "routineComplexity" | "textures" | "fragrance" | "productPreference" | "budget" | "morningTime" | "eveningTime" | "timezone";
/** Questions stored with the answers; owned products have their own list. */
export type AnswerKey = Exclude<QuestionKey, "ownedProducts">;
export type QuestionType = "SINGLE_SELECT" | "MULTI_SELECT" | "ALLERGIES" | "NUMBER" | "TIME" | "TIMEZONE" | "OWNED_PRODUCTS";

interface Texts {
  titleEn: string;
  titleAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
}

export interface QuestionOption {
  /** What is submitted: a fixed code or the id of a managed option. */
  value: string;
  code: string;
  labelEn: string;
  labelAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
  exclusive: boolean;
  adultsOnly: boolean;
}

export interface Question extends Texts {
  key: QuestionKey;
  type: QuestionType;
  required: boolean;
  visibleWhen: { question: QuestionKey; in: string[] } | null;
  options: QuestionOption[];
  maxSelections: number | null;
  min: number | null;
  max: number | null;
  currency: string | null;
}

export interface QuestionnaireScreen extends Texts {
  key: string;
  questions: Question[];
}

/** `GET /skin-profile/questionnaire` */
export interface Questionnaire {
  version: number;
  publishedAt: string | null;
  notice: { version: string; textEn: string; textAr: string };
  screens: QuestionnaireScreen[];
}

export interface IngredientOption {
  id: string;
  nameEn: string;
  nameAr: string | null;
}

export type AnswerStatus = "NOT_ANSWERED" | "UNKNOWN" | "NONE" | "NO_PREFERENCE" | "SELECTED";
export type AgeRange = "UNDER_18" | "AGE_18_25" | "AGE_25_35" | "AGE_35_PLUS";

export interface CareNotice {
  code: string;
  textEn: string;
  textAr: string;
}

/** Saved answers; null means not answered. */
export interface SavedAnswers {
  ageRange: AgeRange | null;
  skinType: string | null;
  sensitivity: string | null;
  concerns: string[] | null;
  goals: string[] | null;
  allergies: { selection: string[]; ingredients: IngredientOption[] } | null;
  currentRoutine: string | null;
  routineComplexity: string | null;
  textures: string[] | null;
  fragrance: string | null;
  productPreference: string | null;
  budget: { amount: number; currency: string | null } | null;
  morningTime: string | null;
  eveningTime: string | null;
  timezone: string | null;
}

/** `GET /skin-profile/details` */
export interface SkinProfile {
  exists: boolean;
  /** Sent back as `expectedProfileVersion`. */
  version: number;
  questionnaireVersion: number | null;
  currentQuestionnaireVersion: number;
  provenance: "QUESTIONNAIRE" | "EARLIER_FORM" | null;
  completion: { status: "NOT_STARTED" | "INCOMPLETE" | "COMPLETE"; missing: AnswerKey[] };
  age: { range: AgeRange | null; source: "DATE_OF_BIRTH" | "ANSWER" | null };
  carePath: "STANDARD" | "GENERAL_CARE";
  answers: SavedAnswers | null;
  statuses: Record<AnswerKey, AnswerStatus> | null;
  notices: CareNotice[];
  submittedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** `answers` of `PUT /skin-profile/answers`: only what changed; null clears an optional answer. */
export type AnswerChanges = Partial<Record<AnswerKey, unknown>>;

export interface SubmitAnswers {
  questionnaireVersion: number;
  expectedProfileVersion: number;
  noticeVersion: string;
  answers: AnswerChanges;
}

export interface CatalogProductRef {
  id: string;
  slug: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  brand: string | null;
  imageUrl: string | null;
  isAvailable: boolean;
}

export type OwnedProductUsage = "IN_USE" | "NOT_IN_USE";

/** `GET /skin-profile/owned-products` */
export interface OwnedProducts {
  items: { usage: OwnedProductUsage; createdAt: string; updatedAt: string; product: CatalogProductRef }[];
  limit: number;
}

/** `GET /skin-profile/privacy` */
export interface SkinPrivacy {
  personalization: { status: "NOT_SET" | "GRANTED" | "DECLINED"; noticeVersion: string | null; decidedAt: string | null };
  /** Whether what the customer does in the shop is used, and if not, why. */
  activity: ActivityPermission;
  currentNoticeVersion: string;
}

import type { AgeRange, ProductPreference } from '../../generated/prisma/enums.js';

export interface SkinTypeOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
}

export type SkinConcernOption = SkinTypeOption;

export interface BeautyGoalOption {
  id: string;
  code: string;
  name: string;
}

export interface QuestionnaireAnswers {
  /** Null when not answered, or answered with a value only the questionnaire offers. */
  ageRange: AgeRange | null;
  productPreference: ProductPreference | null;
  submittedAt: Date | string;
}

/**
 * Current skin profile of the authenticated user. When the user has not created
 * a profile yet, `exists` is false and every field is empty.
 */
export interface SkinProfileResponse {
  exists: boolean;
  skinType: SkinTypeOption | null;
  concerns: SkinConcernOption[];
  goals: BeautyGoalOption[];
  questionnaire: QuestionnaireAnswers | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

export interface CreateSkinProfileInput {
  skinTypeId: string;
  concernIds: string[];
  beautyGoalIds: string[];
  ageRange: AgeRange;
  productPreference: ProductPreference;
}

export type UpdateSkinProfileInput = Partial<CreateSkinProfileInput>;

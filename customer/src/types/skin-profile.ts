/** Backend `AgeRange` enum (prisma/schema.prisma). */
export type AgeRange = "AGE_18_25" | "AGE_25_35" | "AGE_35_PLUS";

/** Backend `ProductPreference` enum. */
export type ProductPreference = "NATURAL" | "PREMIUM" | "SIMPLE_ROUTINE";

/** `GET /skin-profile/skin-types` and `/skin-profile/concerns` items. */
export interface SkinOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
}

/** `GET /skin-profile/goals` items. */
export interface BeautyGoalOption {
  id: string;
  code: string;
  name: string;
}

export interface SkinProfileOptions {
  skinTypes: SkinOption[];
  concerns: SkinOption[];
  goals: BeautyGoalOption[];
}

/** Backend `SkinProfileResponse`; `exists` is false and every field empty until the customer saves one. */
export interface SkinProfile {
  exists: boolean;
  skinType: SkinOption | null;
  concerns: SkinOption[];
  goals: BeautyGoalOption[];
  questionnaire: { ageRange: AgeRange; productPreference: ProductPreference; submittedAt: string } | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Body of `POST /skin-profile` (`createSkinProfileSchema`). */
export interface SkinProfileInput {
  skinTypeId: string;
  concernIds: string[];
  beautyGoalIds: string[];
  ageRange: AgeRange;
  productPreference: ProductPreference;
}

/** Body of `PATCH /skin-profile`: provided fields replace the saved ones. */
export type SkinProfileUpdate = Partial<SkinProfileInput>;

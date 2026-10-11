import { describe, expect, it } from "vitest";

import {
  AGE_RANGES,
  EMPTY_SKIN_PROFILE_VALUES,
  MAX_SELECTIONS,
  PRODUCT_PREFERENCES,
  firstStepWithError,
  skinProfileChanges,
  skinProfileFormValues,
  skinProfileSaveProblem,
  skinProfileSchema,
  toSkinProfileSnapshot,
  validateStep,
} from "@/features/skin-profile/lib/skin-profile";
import { emptySkinProfile, skinOptions, skinProfile } from "@/test/skin-profile-fixtures";
import { ApiError } from "@/types/api-error";

const complete = {
  skinTypeId: "st-oily",
  ageRange: "AGE_18_25",
  productPreference: "PREMIUM",
  beautyGoalIds: ["bg-glow"],
  concernIds: [],
} as const;

describe("skin profile options", () => {
  it("offers exactly the backend's age range and product preference values", () => {
    expect(AGE_RANGES.map((option) => option.value)).toEqual(["AGE_18_25", "AGE_25_35", "AGE_35_PLUS"]);
    expect(PRODUCT_PREFERENCES.map((option) => option.value)).toEqual(["NATURAL", "PREMIUM", "SIMPLE_ROUTINE"]);
    expect(MAX_SELECTIONS).toBe(10);
  });
});

describe("skinProfileSchema", () => {
  it("accepts a complete profile and allows empty goals and concerns, like the backend", () => {
    expect(skinProfileSchema.parse({ ...complete, beautyGoalIds: [] })).toEqual({ ...complete, beautyGoalIds: [] });
  });

  it("requires a skin type, age range and product preference", () => {
    const result = skinProfileSchema.safeParse(EMPTY_SKIN_PROFILE_VALUES);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["skinTypeId", "ageRange", "productPreference"]);
  });

  it("caps goals and concerns at 10 and rejects duplicates", () => {
    const eleven = Array.from({ length: 11 }, (_, index) => `id-${index}`);
    expect(skinProfileSchema.safeParse({ ...complete, concernIds: eleven }).error?.issues[0]?.message).toBe("Choose up to 10 concerns");
    expect(skinProfileSchema.safeParse({ ...complete, beautyGoalIds: ["a", "a"] }).success).toBe(false);
  });

  it("validates one step at a time and points at the first step with an error", () => {
    expect(validateStep(0, EMPTY_SKIN_PROFILE_VALUES)).toEqual({ skinTypeId: "Choose the skin type that describes you best" });
    expect(Object.keys(validateStep(1, EMPTY_SKIN_PROFILE_VALUES))).toEqual(["ageRange", "productPreference"]);
    expect(validateStep(2, EMPTY_SKIN_PROFILE_VALUES)).toEqual({});
    expect(firstStepWithError({ concernIds: "x" })).toBe(2);
    expect(firstStepWithError({ ageRange: "x", concernIds: "y" })).toBe(1);
  });
});

describe("form values and changes", () => {
  it("starts empty without a profile and prefills saved answers", () => {
    expect(skinProfileFormValues(emptySkinProfile, skinOptions)).toEqual(EMPTY_SKIN_PROFILE_VALUES);
    expect(skinProfileFormValues(skinProfile(), skinOptions)).toEqual({
      skinTypeId: "st-combo",
      ageRange: "AGE_25_35",
      productPreference: "NATURAL",
      beautyGoalIds: ["bg-hyd"],
      concernIds: ["sc-acne", "sc-spots"],
    });
  });

  it("drops saved choices the store no longer offers", () => {
    const retired = { id: "sc-old", code: "OLD", name: "Retired", description: null, iconUrl: null };
    const values = skinProfileFormValues(skinProfile({ concerns: [retired, skinOptions.concerns[0]!] }), skinOptions);
    expect(values.concernIds).toEqual(["sc-acne"]);
  });

  it("sends only changed answers and ignores selection order", () => {
    const profile = skinProfile();
    const same = skinProfileSchema.parse({ ...skinProfileFormValues(profile, skinOptions), concernIds: ["sc-spots", "sc-acne"] });
    expect(skinProfileChanges(profile, same)).toEqual({});
    const edited = skinProfileSchema.parse({ ...skinProfileFormValues(profile, skinOptions), ageRange: "AGE_35_PLUS", beautyGoalIds: [] });
    expect(skinProfileChanges(profile, edited)).toEqual({ ageRange: "AGE_35_PLUS", beautyGoalIds: [] });
  });
});

describe("skinProfileSaveProblem", () => {
  it("reloads choices when one was retired and the profile when it changed elsewhere", () => {
    expect(skinProfileSaveProblem(new ApiError("inactive", 400)).reload).toBe("options");
    expect(skinProfileSaveProblem(new ApiError("exists", 409)).reload).toBe("profile");
    expect(skinProfileSaveProblem(new ApiError("missing", 404)).reload).toBe("profile");
  });

  it("maps validation errors to their answers and explains network failures", () => {
    const problem = skinProfileSaveProblem(
      new ApiError("Validation failed", 422, "VALIDATION_ERROR", [{ path: "body.ageRange", message: "Age range must be one of: …" }]),
    );
    expect(problem.fields).toEqual({ ageRange: "Age range must be one of: …" });
    expect(skinProfileSaveProblem(new ApiError("offline", 0)).message).toContain("couldn't reach");
    expect(skinProfileSaveProblem(new Error("boom")).reload).toBeNull();
  });
});

describe("toSkinProfileSnapshot", () => {
  it("exposes saved answers by code for later features and nothing for an empty profile", () => {
    expect(toSkinProfileSnapshot(emptySkinProfile)).toBeNull();
    expect(toSkinProfileSnapshot(skinProfile())).toEqual({
      skinType: { code: "COMBINATION", name: "Combination Skin" },
      ageRange: "AGE_25_35",
      productPreference: "NATURAL",
      concerns: [
        { code: "ACNE", name: "Acne & Blemishes" },
        { code: "DARK_SPOTS", name: "Dark Spots" },
      ],
      goals: [{ code: "HYDRATION", name: "Deep Hydration" }],
      updatedAt: "2026-10-01T10:00:00.000Z",
    });
  });
});

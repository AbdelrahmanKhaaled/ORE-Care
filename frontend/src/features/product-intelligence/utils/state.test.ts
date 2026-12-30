import { describe, expect, it } from "vitest";
import { ApiError } from "@/types/api-error";
import { COPY, SERVER_MESSAGES_AR } from "../copy";
import { approved, options, uid } from "../test-fixtures";
import { EMPTY_STATE, affectsSafety, errorText, serverFieldErrors, toChanges, validateState, withField } from "./state";

const t = COPY.en;
const never = () => false;

describe("copy", () => {
  const paths = (value: unknown, prefix = ""): string[] =>
    typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, item]) => paths(item, `${prefix}.${key}`)) : [prefix];
  const text = (value: unknown): string[] =>
    typeof value === "function" ? [String(value("x", "y"))] : typeof value === "object" && value !== null ? Object.values(value).flatMap(text) : [String(value)];

  it("has exactly the same entries in Arabic and English", () => {
    expect(paths(COPY.ar).sort()).toEqual(paths(COPY.en).sort());
  });

  it("has no empty text and no untranslated Arabic entry", () => {
    expect([...text(COPY.en), ...text(COPY.ar)].filter((item) => item.trim() === "")).toEqual([]);
    expect([...text(COPY.ar), ...Object.values(SERVER_MESSAGES_AR)].filter((item) => !/[\u0600-\u06FF]/.test(item))).toEqual([]);
  });
});

describe("editing", () => {
  it("sends only what changed and ignores order, spacing and empty text", () => {
    const before = { ...EMPTY_STATE, skinTypeIds: [uid(11), uid(12)] };
    expect(toChanges(before, { ...before, skinTypeIds: [uid(12), uid(11)], instructionsEn: "   " })).toEqual({});
    expect(toChanges(before, { ...before, adminPriority: 5 })).toEqual({ adminPriority: 5 });
  });

  it("never marks anything as complete, safe or allergen-free on its own", () => {
    const withIngredient = withField(EMPTY_STATE, "ingredients", [{ ingredientId: uid(71), isKey: false }]);
    expect(withIngredient.ingredientsDeclaration).toBe("PARTIAL");
    expect(withIngredient.allergenDeclaration).toBe("NOT_PROVIDED");
    const emptied = withField(withField(EMPTY_STATE, "allergens", [{ ingredientId: uid(71), presence: "CONTAINS" }]), "allergens", []);
    expect(emptied.allergenDeclaration).toBe("DECLARED");
  });

  it("suggests the period of a step only while nothing was answered", () => {
    const sunscreen = withField(EMPTY_STATE, "routineStepId", uid(42), options.routineSteps);
    expect([sunscreen.useMorning, sunscreen.useEvening]).toEqual([true, false]);
    const answered = withField({ ...EMPTY_STATE, useMorning: false, useEvening: true }, "routineStepId", uid(42), options.routineSteps);
    expect([answered.useMorning, answered.useEvening]).toEqual([false, true]);
  });

  it("drops the weekly limit with its frequency and the routine switch with the face classification", () => {
    expect(withField({ ...EMPTY_STATE, usageFrequency: "WEEKLY_LIMIT", maxUsesPerWeek: 2 }, "usageFrequency", "DAILY").maxUsesPerWeek).toBeNull();
    expect(withField(approved().intelligence, "careClass", "BODY_CARE").routineEnabled).toBe(false);
  });

  it("knows which changes withdraw an approval", () => {
    const state = approved().intelligence;
    expect(affectsSafety(state, { ...state, adminPriority: 9, skinConcernIds: [], recommendationEnabled: false })).toBe(false);
    expect(affectsSafety(state, { ...state, ingredients: [{ ingredientId: uid(71), isKey: true }] })).toBe(false);
    expect(affectsSafety(state, { ...state, ingredients: [] })).toBe(true);
    expect(affectsSafety(state, { ...state, skinTypeIds: [uid(12)] })).toBe(true);
  });
});

describe("validateState", () => {
  it("accepts an empty draft and a complete product", () => {
    expect(validateState(EMPTY_STATE, never, t)).toEqual({});
    expect(validateState(approved().intelligence, never, t)).toEqual({});
  });

  it.each([
    [{ usageFrequency: "WEEKLY_LIMIT" }, "maxUsesPerWeek"],
    [{ usageFrequency: "WEEKLY_LIMIT", maxUsesPerWeek: 9 }, "maxUsesPerWeek"],
    [{ useMorning: false, useEvening: false }, "useMorning"],
    [{ ingredients: [{ ingredientId: uid(71), isKey: false }] }, "ingredientsDeclaration"],
    [{ ingredientsDeclaration: "COMPLETE" }, "ingredients"],
    [{ allergenDeclaration: "DECLARED" }, "allergens"],
    [{ restrictionStatus: "HAS_RESTRICTIONS" }, "warningsEn"],
    [{ warningsEn: "Test" }, "restrictionStatus"],
    [{ routineEnabled: true }, "routineEnabled"],
    [{ adminPriority: 101 }, "adminPriority"],
  ] as const)("rejects %j", (change, field) => {
    expect(Object.keys(validateState({ ...EMPTY_STATE, ...(change as object) }, never, t))).toEqual([field]);
  });

  it("does not let a product claim no allergens while listing a known one", () => {
    expect(validateState(approved().intelligence, (id) => id === uid(71), t)).toHaveProperty("allergenDeclaration");
  });
});

describe("API errors", () => {
  it("explains missing fields, stale versions and permissions in Arabic", () => {
    const missing = new ApiError("Required information is missing", 422, "UNPROCESSABLE", [], { missingFields: ["ALLERGENS"] });
    expect(errorText(missing, COPY.ar, "ar")).toContain(COPY.ar.missing.ALLERGENS);
    expect(errorText(new ApiError("x", 409, "CONFLICT", [], { reason: "STALE_VERSION" }), COPY.ar, "ar")).toBe(COPY.ar.errors.stale);
    expect(errorText(new ApiError("x", 403), COPY.ar, "ar")).toBe(COPY.ar.errors.forbidden);
  });

  it("maps validation paths to fields", () => {
    const error = new ApiError("Invalid", 422, "VALIDATION_ERROR", [{ path: "changes.maxUsesPerWeek", message: "Must be between 1 and 7" }, { path: "allergens", message: "Add the declared allergens" }]);
    expect(serverFieldErrors(error, "en")).toEqual({ maxUsesPerWeek: "Must be between 1 and 7", allergens: "Add the declared allergens" });
    expect(serverFieldErrors(error, "ar").allergens).toBe(COPY.ar.validation.allergensNeeded);
  });
});

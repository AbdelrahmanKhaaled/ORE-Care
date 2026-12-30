import { beforeEach, describe, expect, it } from "vitest";

import { answerChanges, clearSkinProgress, currentDraft, problemsOf, progressKey, readProgress, savedDraft, saveProblem, toggleChoice, visibleScreens, writeProgress, type DraftChanges } from "@/features/skin-profile/lib/questionnaire";
import { emptySkinProfile, questionnaire, savedAnswers, skinProfile } from "@/test/skin-profile-fixtures";
import { ApiError } from "@/types/api-error";
import type { SkinProfile } from "@/types/skin-profile";

function form(profile: SkinProfile, changes: DraftChanges = {}) {
  const saved = savedDraft(profile, questionnaire);
  const draft = currentDraft(saved, changes, profile, questionnaire);
  const screens = visibleScreens(questionnaire, profile, draft);
  return { saved, draft, screens, keys: screens.flatMap((screen) => screen.questions.map((question) => question.key)), changes: answerChanges(saved, draft, screens) };
}

describe("which questions are shown", () => {
  it("shows a conditional question only for the answers it belongs to", () => {
    expect(form(emptySkinProfile).keys).not.toContain("ownedProducts");
    expect(form(emptySkinProfile, { currentRoutine: "NONE" }).keys).not.toContain("ownedProducts");
    expect(form(emptySkinProfile, { currentRoutine: "BASIC" }).keys).toContain("ownedProducts");
  });

  it("does not ask the age when the account has a date of birth", () => {
    expect(form(skinProfile()).keys).toContain("ageRange");
    expect(form(skinProfile({ age: { range: "AGE_25_35", source: "DATE_OF_BIRTH" } })).keys).not.toContain("ageRange");
  });

  it("leaves out choices for adults under 18, also when they were chosen before the age", () => {
    const minor = form(emptySkinProfile, { concerns: ["sc-wrinkles", "sc-acne"], ageRange: "UNDER_18" });
    const concerns = minor.screens.flatMap((screen) => screen.questions).find((question) => question.key === "concerns")!;
    expect(concerns.options.map((option) => option.value)).toEqual(["NONE", "sc-acne"]);
    expect(minor.changes.concerns).toEqual(["sc-acne"]);
    expect(form(skinProfile({ age: { range: "UNDER_18", source: "DATE_OF_BIRTH" } }), { concerns: ["sc-wrinkles"] }).draft.concerns).toEqual([]);
  });
});

describe("what is sent", () => {
  it("sends nothing when nothing changed, whatever the order of the choices", () => {
    expect(form(skinProfile()).changes).toEqual({});
    const two = skinProfile({ answers: { ...savedAnswers, concerns: ["sc-acne", "sc-wrinkles"] } });
    expect(form(two, { concerns: ["sc-wrinkles", "sc-acne"] }).changes).toEqual({});
  });

  it("sends only changed answers, and null for an optional answer that was cleared", () => {
    expect(form(skinProfile(), { skinType: "NOT_SURE", budget: "" }).changes).toEqual({ skinType: "NOT_SURE", budget: null });
    expect(form(skinProfile(), { budget: "250.50" }).changes).toEqual({ budget: 250.5 });
  });

  it("sends the chosen ingredients only with a known allergy", () => {
    const ingredients = savedAnswers.allergies!.ingredients;
    expect(form(skinProfile(), { allergies: { selection: ["KNOWN", "OTHER"], ingredients } }).changes).toEqual({ allergies: { selection: ["KNOWN", "OTHER"], ingredientIds: ["in-1"] } });
    expect(form(skinProfile(), { allergies: { selection: ["NOT_SURE"], ingredients } }).changes).toEqual({ allergies: { selection: ["NOT_SURE"], ingredientIds: [] } });
  });

  it("asks again when the saved choice is no longer offered", () => {
    const profile = skinProfile({ answers: { ...savedAnswers, skinType: "st-retired" } });
    expect(form(profile).draft.skinType).toBe("");
    expect(form(profile).changes).toEqual({});
    expect(problemsOf(form(profile).screens[0]!.questions, form(profile).draft)).toEqual({ skinType: "required" });
  });
});

describe("choices and problems", () => {
  const options = [{ value: "NONE", exclusive: true }, { value: "a", exclusive: false }, { value: "b", exclusive: false }];

  it("keeps an exclusive choice alone", () => {
    expect(toggleChoice(["a", "b"], options[0]!, options)).toEqual(["NONE"]);
    expect(toggleChoice(["NONE"], options[1]!, options)).toEqual(["a"]);
    expect(toggleChoice(["a", "b"], options[1]!, options)).toEqual(["b"]);
  });

  it("asks for required answers, an ingredient and a valid amount", () => {
    const { screens, draft } = form(emptySkinProfile, { allergies: { selection: ["KNOWN"], ingredients: [] }, budget: "12.345" });
    expect(problemsOf(screens.flatMap((screen) => screen.questions), draft)).toEqual({ ageRange: "required", skinType: "required", concerns: "required", allergies: "ingredient", budget: "budget" });
    for (const budget of ["0", "-5", "abc", "100001"]) expect(problemsOf(screens.at(-1)!.questions, { ...draft, budget })).toEqual({ budget: "budget" });
    expect(problemsOf(screens.at(-1)!.questions, { ...draft, budget: "" })).toEqual({});
  });

  it.each([
    [new ApiError("x", 0), "offline", null],
    [new ApiError("x", 409, "CONFLICT", [], { reason: "STALE_VERSION" }), "stale", "profile"],
    [new ApiError("x", 409, "CONFLICT", [], { reason: "NOTICE_CHANGED" }), "notice", "questionnaire"],
    [new ApiError("x", 404), "unavailable", "questionnaire"],
    [new ApiError("x", 500), "failed", null],
    [new Error("x"), "failed", null],
  ])("explains a rejected save (%#)", (error, message, reload) => {
    expect(saveProblem(error)).toEqual({ message, reload, questions: {} });
  });

  it("points at the refused questions", () => {
    const error = new ApiError("x", 422, "VALIDATION_ERROR", [{ path: "answers.concerns", message: "no" }, { path: "body", message: "?" }]);
    expect(saveProblem(error)).toEqual({ message: "review", reload: null, questions: { concerns: "server" } });
  });
});

describe("progress in this tab", () => {
  beforeEach(() => window.sessionStorage.clear());

  it("is kept per customer and questionnaire version", () => {
    writeProgress(progressKey("u1", 1), { screen: "concerns", changes: { skinType: "st-oily" } });
    expect(readProgress(progressKey("u1", 1))).toEqual({ screen: "concerns", changes: { skinType: "st-oily" } });
    expect(readProgress(progressKey("u2", 1))).toBeNull();
    expect(readProgress(progressKey("u1", 2))).toBeNull();
  });

  it("ignores damaged data and clears only its own keys", () => {
    const key = progressKey("u1", 1);
    window.sessionStorage.setItem(key, "{oops");
    expect(readProgress(key)).toBeNull();
    window.sessionStorage.setItem(key, JSON.stringify({ screen: "x", changes: { concerns: "sc-acne", allergies: {}, other: 1, skinType: "st-oily" } }));
    expect(readProgress(key)?.changes).toEqual({ skinType: "st-oily" });
    window.sessionStorage.setItem("something-else", "1");
    clearSkinProgress();
    expect(window.sessionStorage.length).toBe(1);
  });
});

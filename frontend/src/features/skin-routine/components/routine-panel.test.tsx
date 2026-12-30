import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { setIntelligenceLanguage } from "@/features/product-intelligence/language";
import { options } from "@/features/product-intelligence/test-fixtures";
import * as intelligence from "@/services/api/product-intelligence.api";
import * as api from "@/services/api/skin-routine.api";
import { ApiError } from "@/types/api-error";
import type { RoutineCoverage, RoutinePreview, RoutineSettings, RoutineStepOption, RoutineTemplate, RoutineTemplateState, RoutineTemplateStep } from "@/types/skin-routine";
import { CoverageCard } from "./coverage-card";
import { RoutinePanel } from "./routine-panel";

const toast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/skin-routine.api");
vi.mock("@/services/api/product-intelligence.api");

const mocked = vi.mocked(api);
const PUBLISHER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "ROUTINE_TEMPLATE_PUBLISH"]) };
/** Published structures before there was a permission of its own, and still may. */
const APPROVER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "PRODUCT_INTELLIGENCE_APPROVE"]) };
const VIEWER = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) };

const option = (code: string, nameEn: string, nameAr: string, sortOrder: number, over: Partial<RoutineStepOption> = {}): RoutineStepOption => ({ code, nameEn, nameAr, sortOrder, isCore: false, isActive: true, morning: true, evening: true, ...over });
const steps = [
  option("CLEANSER", "Cleanser", "منظف", 10, { isCore: true }),
  option("SERUM", "Serum", "سيروم", 30),
  option("TREATMENT", "Treatment", "علاج موضعي", 40, { morning: false }),
  option("SUNSCREEN", "Sunscreen", "واقي شمس", 60, { isCore: true, evening: false }),
];
const step = (code: string, over: Partial<RoutineTemplateStep> = {}): RoutineTemplateStep => ({ code, basic: "REQUIRED", complete: "REQUIRED", generalCare: true, descriptionEn: null, descriptionAr: null, ...over });
const optional = { basic: "OFF", complete: "OPTIONAL", generalCare: false } as const;
const period = (titleEn: string, list: RoutineTemplateStep[]) => ({ titleEn, titleAr: `${titleEn} ع`, descriptionEn: null, descriptionAr: null, steps: list });
const config: RoutineTemplate = { morning: period("Morning routine", [step("CLEANSER"), step("SUNSCREEN")]), evening: period("Evening routine", [step("CLEANSER"), step("TREATMENT", optional)]) };
const weights = { skinType: 30, concerns: 25, ingredients: 20, preferences: 10, budget: 10, priority: 5 };
const state = (version = 1, value = config): RoutineTemplateState => ({
  current: { version, config: value, note: null, createdAt: "2026-12-01T10:00:00.000Z", createdBy: version === 1 ? null : { id: "a", fullName: "Sara" } }, steps, limits: { stepsPerPeriod: 8, requiredSteps: 6 }, weights,
});
const product = (id: string, nameEn: string) => ({ id, name: nameEn, nameEn, nameAr: `${nameEn} ع`, sku: null });
const preview: RoutinePreview = {
  synthetic: true, limits: { candidatesPerStep: 50 }, blockedBy: [],
  outcome: "PARTIAL", templateVersion: 1, complexity: "BASIC", carePath: "GENERAL_CARE", estimatedCost: 40, currency: "SAR", truncated: false,
  steps: [
    {
      period: "MORNING", code: "CLEANSER", nameEn: "Cleanser", nameAr: "منظف", isRequired: true, gap: null,
      selected: { product: product("p1", "Test wash"), reasons: [{ code: "MATCHES_SKIN_TYPE", textEn: "Meant for your skin type", textAr: "مخصص لنوع بشرتك" }], cautions: [{ textEn: "Test caution", textAr: null }] },
      candidates: [{ product: product("p1", "Test wash"), score: 21, signals: { skinType: 0.6, concerns: null, ingredients: null, preferences: null, budget: null, priority: 0.6 } }],
      excluded: [{ product: product("p2", "Test scrub"), reasons: ["NOT_FOR_SENSITIVE_SKIN", "OUT_OF_STOCK"] }],
    },
    { period: "MORNING", code: "SUNSCREEN", nameEn: "Sunscreen", nameAr: "واقي شمس", isRequired: true, selected: null, gap: { code: "NO_APPROVED_PRODUCT", textEn: "No product has been checked", textAr: "لم تتم مراجعة أي منتج" }, candidates: [], excluded: [] },
  ],
};

const coverage: RoutineCoverage = {
  templateVersion: 1,
  structures: [
    { complexity: "BASIC", carePath: "STANDARD", slots: [{ period: "MORNING", code: "CLEANSER", required: true, ready: 3 }, { period: "MORNING", code: "SUNSCREEN", required: true, ready: 0 }], gaps: [{ period: "MORNING", code: "SUNSCREEN" }] },
    { complexity: "BASIC", carePath: "GENERAL_CARE", slots: [{ period: "NIGHT", code: "CLEANSER", required: true, ready: 1 }], gaps: [] },
  ],
  steps: [
    { code: "CLEANSER", nameEn: "Cleanser", nameAr: "منظف", isCore: true, classified: 7, incomplete: 1, switchedOff: 0, draft: 1, pendingReview: 1, needsRevision: 0, ready: 4, morning: 4, evening: 3, readyInStock: 3, sensitiveSkin: 2, generalCare: 1, skinTypes: [{ id: "t1", ready: 3 }] },
    { code: "SUNSCREEN", nameEn: "Sunscreen", nameAr: "واقي شمس", isCore: true, classified: 0, incomplete: 0, switchedOff: 0, draft: 0, pendingReview: 0, needsRevision: 0, ready: 0, morning: 0, evening: 0, readyInStock: 0, sensitiveSkin: 0, generalCare: 0, skinTypes: [{ id: "t1", ready: 0 }] },
  ],
  skinTypes: [{ id: "t1", name: "Test type", nameEn: "Test type", nameAr: "نوع", missingCoreSteps: ["SUNSCREEN"] }],
  combinations: { checked: 6, confirmed: 2, withWarning: 1, blocked: 0, noRule: 3 }, truncated: false,
};

beforeEach(() => {
  mocked.getRoutineCoverage.mockResolvedValue(coverage);
  mocked.getRoutineTemplate.mockResolvedValue(state());
  mocked.getRoutineTemplateVersions.mockResolvedValue([{ version: 1, note: "Initial structure", createdAt: "2026-12-01T10:00:00.000Z", createdBy: null }]);
  vi.mocked(intelligence.getIntelligenceOptions).mockResolvedValue(options);
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const group = (name: string) => within(screen.getByRole("group", { name }));
async function open(permissions: Parameters<typeof renderWithPermissions>[1] = PUBLISHER) {
  renderWithPermissions(<RoutinePanel />, permissions);
  await screen.findByText("Version 1 in use");
}
const publish = () => {
  fireEvent.click(button("Publish"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish" }));
};

describe("RoutinePanel", () => {
  it("shows which core steps still lack approved products and which combinations lack a rule", async () => {
    renderWithPermissions(<CoverageCard />, VIEWER);
    expect(await screen.findByText("Missing: Sunscreen")).toBeTruthy();
    expect(screen.getByRole("row", { name: "Cleanser (core step) 7 4 3 4 3 2 1 3" })).toBeTruthy();
    expect(screen.getByRole("row", { name: "Cleanser 1 0 1 1 0", hidden: true })).toBeTruthy();
    expect(screen.getByText("No product in stock for: Sunscreen (Morning)")).toBeTruthy();
    expect(screen.getByText("All 1 required steps have a product in stock")).toBeTruthy();
    expect(screen.getByText("Combinations of core products: 6 checked, 2 allowed, 1 allowed with a caution, 0 not allowed, 3 without a rule.")).toBeTruthy();
    act(() => setIntelligenceLanguage("ar"));
    expect(screen.getByText("ينقص: واقي شمس")).toBeTruthy();
  });

  it("adds a step in the usual order of use and publishes only after a confirmation", async () => {
    mocked.saveRoutineTemplate.mockResolvedValue(state(2));
    await open();
    expect(button("Publish").disabled).toBe(true);
    const morning = group("Morning");
    expect(within(morning.getByLabelText("Add a step")).queryByRole("option", { name: "Treatment" })).toBeNull();
    fireEvent.change(morning.getByLabelText("Add a step"), { target: { value: "SERUM" } });
    fireEvent.click(morning.getByRole("button", { name: "Add" }));
    fireEvent.click(button("Publish"));
    expect(mocked.saveRoutineTemplate).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText(/What changed/), { target: { value: "Serum added" } });
    fireEvent.click(dialog.getByRole("button", { name: "Publish" }));
    await screen.findByText("Version 2 in use");
    const [version, saved, note] = mocked.saveRoutineTemplate.mock.calls[0]!;
    expect([version, note]).toEqual([1, "Serum added"]);
    expect(saved.morning.steps.map((item) => item.code)).toEqual(["CLEANSER", "SERUM", "SUNSCREEN"]);
    expect(saved.morning.steps[1]).toMatchObject(optional);
    expect(saved.evening).toEqual(config.evening);
  });

  it("offers no way to remove or relax a core step", async () => {
    await open();
    const cleanser = within(group("Evening").getByRole("listitem", { name: "Cleanser" }));
    expect(cleanser.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(cleanser.queryByRole("combobox")).toBeNull();
    const treatment = within(group("Evening").getByRole("listitem", { name: "Treatment" }));
    expect(treatment.getByRole("button", { name: /Remove/ })).toBeTruthy();
    expect(treatment.queryByRole("checkbox")).toBeNull();
  });

  it("keeps the changes when they are refused or someone else published first", async () => {
    mocked.saveRoutineTemplate.mockRejectedValueOnce(new ApiError("x", 422, "VALIDATION_ERROR", [{ path: "morning.steps", message: "Sunscreen must be the last step" }]));
    await open();
    fireEvent.click(group("Morning").getByRole("button", { name: "Move up: Sunscreen" }));
    publish();
    expect(await screen.findByText("Sunscreen must be the last step")).toBeTruthy();
    act(() => setIntelligenceLanguage("ar"));
    expect(screen.getByText("يجب أن يكون واقي الشمس آخر خطوة")).toBeTruthy();
    act(() => setIntelligenceLanguage("en"));

    mocked.saveRoutineTemplate.mockRejectedValueOnce(new ApiError("x", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
    publish();
    expect(await screen.findByText(/Loading it replaces/)).toBeTruthy();
    expect(group("Morning").getAllByRole("listitem")[0]!.getAttribute("aria-label")).toBe("Sunscreen");
    mocked.getRoutineTemplate.mockResolvedValue(state(5));
    fireEvent.click(button("Load the latest version"));
    expect(await screen.findByText("Version 5 in use")).toBeTruthy();
    expect(group("Morning").getAllByRole("listitem")[0]!.getAttribute("aria-label")).toBe("Cleanser");
  });

  it("is read-only without the permission, but can still be tried out", async () => {
    await open(APPROVER);
    expect(button("Publish")).toBeTruthy();
    cleanup();
    await open(VIEWER);
    expect(screen.getByText(/Changing it needs/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Publish|Add$|Remove|Move/ })).toBeNull();
    expect((screen.getByRole("group", { name: "Morning" }) as HTMLFieldSetElement).disabled).toBe(true);
    expect(button("Show the routine").disabled).toBe(false);
  });

  it("tries a made-up customer and explains what was chosen and what was left out", async () => {
    mocked.previewRoutine.mockResolvedValue(preview);
    await open();
    fireEvent.change(screen.getByLabelText("Age"), { target: { value: "UNKNOWN" } });
    await screen.findByRole("option", { name: options.skinTypes[0]!.nameEn });
    fireEvent.change(screen.getByLabelText("Skin type"), { target: { value: options.skinTypes[0]!.id } });
    fireEvent.change(screen.getByLabelText(/Budget/), { target: { value: "150" } });
    fireEvent.click(button("Show the routine"));
    expect(await screen.findByText("Some required steps have no product")).toBeTruthy();
    expect(mocked.previewRoutine.mock.calls[0]).toEqual([
      { ageRange: null, skinTypeId: options.skinTypes[0]!.id, sensitivity: "LOW", concernIds: [], goalIds: [], allergyIngredientIds: [], complexity: "BASIC", budget: 150 }, undefined,
    ]);
    expect(screen.getByText("Products together: 40.00 SAR")).toBeTruthy();
    expect(screen.getByText(/General care only/, { selector: "p span" })).toBeTruthy();
    expect(screen.getByText("Test caution")).toBeTruthy();
    expect(screen.getByText("No product has been checked")).toBeTruthy();
    expect(screen.getByText(/Not confirmed for sensitive skin, Out of stock/)).toBeTruthy();
    // points = signal x weight; a signal without data is a dash, not a zero
    expect([...screen.getByRole("row", { name: /Test wash/, hidden: true }).querySelectorAll("td")].map((cell) => cell.textContent)).toEqual(["21", "18", "—", "—", "—", "—", "3"]);
    act(() => setIntelligenceLanguage("ar"));
    expect(screen.getByText("لم تتم مراجعة أي منتج")).toBeTruthy();
  });

  it("names why a made-up customer is refused, instead of showing empty steps", async () => {
    mocked.previewRoutine.mockResolvedValue({ ...preview, outcome: "BLOCKED", steps: [], blockedBy: [{ code: "ALLERGY_INFORMATION_INSUFFICIENT", textEn: "Allergies are not known", textAr: "الحساسية غير معروفة" }] });
    await open();
    fireEvent.click(button("Allergies not known"));
    fireEvent.click(button("Show the routine"));
    expect(await screen.findByText("Refused before any product is looked at: Allergies are not known")).toBeTruthy();
    expect(mocked.previewRoutine.mock.calls[0]![0]).toMatchObject({ allergiesUnknown: true, allergyIngredientIds: [] });
    expect(screen.getByText("Made-up customer")).toBeTruthy();
    expect(screen.queryByText(/Products together/)).toBeNull();
  });

  describe("limits", () => {
    const limits = (version: number, changesPerDay = 30): RoutineSettings => ({ version, config: { changesPerDay, reminderMaxDelayMinutes: 90 }, defaults: { changesPerDay: 30, reminderMaxDelayMinutes: 90 }, updatedAt: null, updatedBy: null });
    const ADMIN = { fullAccess: false, codes: new Set(["PRODUCTS_VIEW", "SETTINGS_VIEW", "SETTINGS_UPDATE"]) };
    const perDay = () => screen.getByLabelText(/New routines and replaced products/) as HTMLInputElement;

    it("saves only numbers the server accepts, and keeps them when someone else saved first", async () => {
      mocked.getRoutineSettings.mockResolvedValue(limits(4));
      await open(ADMIN);
      await waitFor(() => expect(perDay().value).toBe("30"));
      const save = () => within(perDay().closest("section")!).getByRole("button", { name: /Save/ }) as HTMLButtonElement;
      expect(save().disabled).toBe(true);
      fireEvent.change(perDay(), { target: { value: "500" } });
      expect(save().disabled).toBe(true);
      fireEvent.change(perDay(), { target: { value: "40" } });
      mocked.saveRoutineSettings.mockRejectedValueOnce(new ApiError("x", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
      fireEvent.click(save());
      const load = await screen.findByRole("button", { name: /Load the latest/ });
      expect(mocked.saveRoutineSettings).toHaveBeenCalledWith(4, { changesPerDay: 40, reminderMaxDelayMinutes: 90 });
      expect(perDay().value).toBe("40");
      mocked.getRoutineSettings.mockResolvedValue(limits(5, 25));
      fireEvent.click(load);
      await waitFor(() => expect(perDay().value).toBe("25"));
    });

    it("are hidden without the permission to see settings", async () => {
      await open();
      expect(mocked.getRoutineSettings).not.toHaveBeenCalled();
    });
  });

  it("tries the unsaved structure when there is one", async () => {
    mocked.previewRoutine.mockResolvedValue({ ...preview, templateVersion: null });
    await open();
    fireEvent.change(group("Evening").getByLabelText("Complete routine"), { target: { value: "REQUIRED" } });
    fireEvent.click(button("Show the routine"));
    expect(await screen.findByText("Tried with your unsaved changes")).toBeTruthy();
    expect(mocked.previewRoutine.mock.calls[0]![1]!.evening.steps[1]).toMatchObject({ code: "TREATMENT", complete: "REQUIRED" });
  });

  it("shows an earlier version without a way to change it, and offers another try when loading fails", async () => {
    mocked.getRoutineTemplate.mockRejectedValueOnce(new ApiError("x", 500));
    mocked.getRoutineTemplateVersion.mockResolvedValue(state().current);
    renderWithPermissions(<RoutinePanel />, PUBLISHER);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    fireEvent.click(await screen.findByRole("button", { name: "View version 1" }));
    const dialog = within(screen.getByRole("dialog"));
    await waitFor(() => expect((dialog.getByRole("group", { name: "Morning" }) as HTMLFieldSetElement).disabled).toBe(true));
  });
});

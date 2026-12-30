import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import * as api from "@/services/api/product-intelligence.api";
import { ApiError } from "@/types/api-error";
import type { CompatibilityRule, Ingredient, TaxonomyOption } from "@/types/product-intelligence";
import { setIntelligenceLanguage } from "../language";
import { APPROVER, EDITOR, VIEWER, options, page, uid } from "../test-fixtures";
import { IntelligenceLibraryView } from "./library-view";

vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/product-intelligence.api");

const mocked = vi.mocked(api);
const oily: TaxonomyOption = { id: uid(11), version: 4, code: "OILY", nameEn: "Oily", nameAr: "دهنية", descriptionAr: null, descriptionEn: null, sortOrder: 1, isActive: true, productCount: 3, mergedOptions: [] };
const ingredient = { id: uid(71), version: 6, nameEn: "Test ingredient A", nameAr: "مكوّن أ", aliases: ["Alias A"], groups: [], isAllergen: true, warningAr: null, warningEn: null, sourceReference: null, isActive: true, productCount: 2 } as Ingredient;
const rule: CompatibilityRule = {
  id: uid(81), scope: "SAME_ROUTINE", effect: "BLOCK", left: { type: "INGREDIENT", id: uid(71), nameEn: "Test ingredient A", nameAr: null },
  right: { type: "GROUP", id: uid(51), nameEn: "Test group", nameAr: null }, skinType: null, reasonAr: null, reasonEn: "Test reason", sourceReference: null,
  status: "DRAFT", isActive: true, version: 2, approvedBy: null, approvedAt: null,
};

beforeEach(() => {
  mocked.getIntelligenceOptions.mockResolvedValue(options);
  mocked.getTaxonomy.mockResolvedValue([oily]);
  mocked.getIngredients.mockResolvedValue(page([ingredient]));
  mocked.getIngredientGroups.mockResolvedValue(page([]));
  mocked.getRoutineSteps.mockResolvedValue(options.routineSteps);
  mocked.getCompatibilityRules.mockResolvedValue(page([rule]));
  mocked.getTemplates.mockResolvedValue(page([]));
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

const open = (tab?: string, permissions: Parameters<typeof renderWithPermissions>[1] = EDITOR) => {
  renderWithPermissions(<IntelligenceLibraryView />, permissions);
  if (tab) fireEvent.click(screen.getByRole("tab", { name: tab }));
};
const dialog = () => screen.getByRole("dialog");
const submit = () => fireEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));

describe("Product intelligence library", () => {
  it("has a screen for every shared list", () => {
    open();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Skin types", "Skin concerns", "Skin goals", "Ingredients", "Ingredient groups", "Routine steps", "Compatibility rules", "Templates",
    ]);
  });

  it("is read-only without the update permission", async () => {
    open(undefined, VIEWER);
    await screen.findByText("Oily");
    expect(screen.queryByRole("button", { name: /Edit|Add/ })).toBeNull();
  });

  it("creates an option after checking its code, and keeps the dialog open on a duplicate", async () => {
    mocked.saveTaxonomyOption.mockRejectedValueOnce(new ApiError("An option with this code already exists", 409));
    open();
    await screen.findByText("Oily");
    fireEvent.click(screen.getByRole("button", { name: "Add skin type" }));
    submit();
    expect(within(dialog()).getAllByRole("alert").length).toBe(2);
    expect(api.saveTaxonomyOption).not.toHaveBeenCalled();
    fireEvent.change(within(dialog()).getByLabelText(/^Code/), { target: { value: "test_type" } });
    fireEvent.change(within(dialog()).getByLabelText(/^English name/), { target: { value: "Test type" } });
    submit();
    expect(await within(dialog()).findByText("An option with this code already exists")).toBeTruthy();
    expect(api.saveTaxonomyOption).toHaveBeenCalledWith("skin-types", null, expect.objectContaining({ code: "TEST_TYPE", nameEn: "Test type", nameAr: null }));
  });

  it("edits an option without ever sending its code", async () => {
    mocked.saveTaxonomyOption.mockResolvedValue(oily);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Oily" }));
    expect((within(dialog()).getByLabelText(/^Code/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(within(dialog()).getByLabelText(/^English name/), { target: { value: "Oily skin" } });
    submit();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [kind, item, input] = mocked.saveTaxonomyOption.mock.calls[0]!;
    expect([kind, item, input.nameEn]).toEqual(["skin-types", oily, "Oily skin"]);
    expect(input).not.toHaveProperty("code");
  });

  it("shows the older concerns that were merged into one", async () => {
    mocked.getTaxonomy.mockResolvedValue([{ ...oily, code: "WRINKLES", nameEn: "Wrinkles", mergedOptions: [{ id: uid(99), code: "AGING", name: "Aging" }] }]);
    open("Skin concerns");
    expect((await screen.findByText("Wrinkles")).closest("tr")!.textContent).toContain("Aging");
  });

  it("filters ingredients and saves aliases as a list", async () => {
    mocked.saveIngredient.mockResolvedValue(ingredient);
    open("Ingredients");
    fireEvent.click(screen.getByRole("checkbox", { name: "Allergens only" }));
    await waitFor(() => expect(api.getIngredients).toHaveBeenLastCalledWith(expect.objectContaining({ isAllergen: true, page: 1 })));
    fireEvent.click(await screen.findByRole("button", { name: "Edit Test ingredient A" }));
    fireEvent.change(within(dialog()).getByLabelText("Other names"), { target: { value: "One, Two، Three," } });
    submit();
    await waitFor(() => expect(api.saveIngredient).toHaveBeenCalledWith(ingredient, expect.objectContaining({ aliases: ["One", "Two", "Three"] })));
  });

  it("keeps what was typed when someone else saved first, and starts from the latest version afterwards", async () => {
    mocked.saveIngredient.mockRejectedValue(new ApiError("changed", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
    open("Ingredients");
    fireEvent.click(await screen.findByRole("button", { name: "Edit Test ingredient A" }));
    fireEvent.change(within(dialog()).getByLabelText(/^English name/), { target: { value: "Mine" } });
    mocked.getIngredients.mockResolvedValue(page([{ ...ingredient, version: 7, nameEn: "Theirs" }]));
    submit();
    expect(await within(dialog()).findByText(/Someone else changed this/)).toBeTruthy();
    expect((within(dialog()).getByLabelText(/^English name/) as HTMLInputElement).value).toBe("Mine");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit Theirs" }));
    submit();
    await waitFor(() => expect(mocked.saveIngredient).toHaveBeenLastCalledWith(expect.objectContaining({ version: 7 }), expect.objectContaining({ nameEn: "Theirs" })));
  });

  it("needs at least one period for a routine step", async () => {
    open("Routine steps");
    fireEvent.click(await screen.findByRole("button", { name: "Edit Cleanser" }));
    fireEvent.click(within(dialog()).getByRole("checkbox", { name: "Morning" }));
    fireEvent.click(within(dialog()).getByRole("checkbox", { name: "Evening" }));
    submit();
    expect(within(dialog()).getByText("Choose at least one of morning and evening")).toBeTruthy();
    expect(api.saveRoutineStep).not.toHaveBeenCalled();
  });

  it("creates a rule as a draft and does not offer approval to editors", async () => {
    mocked.createCompatibilityRule.mockResolvedValue(rule);
    open("Compatibility rules");
    await screen.findByText("Test reason");
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add rule" }));
    expect(dialog().textContent).toContain("no effect until it is approved");
    fireEvent.change(within(dialog()).getByLabelText("Applies to"), { target: { value: "SKIN_TYPE" } });
    fireEvent.change(within(dialog()).getByLabelText("Type: First ingredient or group"), { target: { value: "GROUP" } });
    await within(dialog()).findByRole("option", { name: "Test group" });
    fireEvent.change(within(dialog()).getByLabelText("Group: First ingredient or group"), { target: { value: uid(51) } });
    fireEvent.change(within(dialog()).getByLabelText(/^Skin type/), { target: { value: uid(12) } });
    fireEvent.change(within(dialog()).getByLabelText(/^English reason/), { target: { value: "Synthetic" } });
    submit();
    await waitFor(() =>
      expect(api.createCompatibilityRule).toHaveBeenCalledWith(
        expect.objectContaining({ scope: "SKIN_TYPE", left: { type: "GROUP", id: uid(51) }, right: null, skinTypeId: uid(12), reasonEn: "Synthetic" })
      )
    );
  });

  it("approves a rule only after confirmation, with its version", async () => {
    mocked.setCompatibilityRuleStatus.mockResolvedValue({ ...rule, status: "APPROVED", impact: { affected: 2, approvalsWithdrawn: 1 } });
    open("Compatibility rules", APPROVER);
    fireEvent.click(await screen.findByRole("button", { name: /^Approve/ }));
    expect(api.setCompatibilityRuleStatus).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(api.setCompatibilityRuleStatus).toHaveBeenCalledWith(uid(81), "approve", 2));
  });

  it("shows an approved rule without letting it be saved", async () => {
    mocked.getCompatibilityRules.mockResolvedValue(page([{ ...rule, status: "APPROVED" }]));
    open("Compatibility rules");
    fireEvent.click(await screen.findByRole("button", { name: /^Edit/ }));
    expect(dialog().textContent).toContain("Withdraw the rule to change it");
    expect(within(dialog()).queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("does not offer per-product facts in a template and refuses an empty one", async () => {
    mocked.createTemplate.mockResolvedValue({ id: uid(61), name: "T", description: null, fields: {}, isActive: true, version: 1 });
    open("Templates");
    expect(await screen.findByText("Nothing here yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add template" }));
    const fields = within(within(dialog()).getByLabelText(/Add a field/)).getAllByRole("option").map((option) => option.textContent);
    for (const fact of ["Ingredients", "Allergens", "Sensitive skin", "Restrictions", "English warnings"]) expect(fields).not.toContain(fact);
    fireEvent.change(within(dialog()).getByLabelText(/^Template name/), { target: { value: "T" } });
    submit();
    expect(within(dialog()).getByText("This field is required")).toBeTruthy();
    fireEvent.change(within(dialog()).getByLabelText(/Add a field/), { target: { value: "usageFrequency" } });
    fireEvent.change(within(dialog()).getByRole("combobox", { name: "How often" }), { target: { value: "DAILY" } });
    submit();
    await waitFor(() => expect(api.createTemplate).toHaveBeenCalledWith({ name: "T", description: null, isActive: true, fields: { usageFrequency: "DAILY" } }));
  });

  it("shows a load failure and an Arabic, right-to-left screen", async () => {
    mocked.getTaxonomy.mockRejectedValueOnce(new ApiError("x", 500));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("Oily");
    fireEvent.click(screen.getByRole("button", { name: "العربية" }));
    expect(screen.getByRole("heading", { level: 1, name: "ذكاء المنتجات" }).closest("[dir]")!.getAttribute("dir")).toBe("rtl");
    expect(screen.getByRole("button", { name: "تعديل دهنية" })).toBeTruthy();
  });
});

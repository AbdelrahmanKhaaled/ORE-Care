import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import * as api from "@/services/api/product-intelligence.api";
import { getProducts } from "@/services/api/products.api";
import { ApiError } from "@/types/api-error";
import type { Ingredient } from "@/types/product-intelligence";
import { setIntelligenceLanguage } from "../language";
import { APPROVER, EDITOR, OTHER_ID, PRODUCT_ID, VIEWER, approved, intelligence, options, page, uid } from "../test-fixtures";
import { ProductIntelligenceTab } from "./product-intelligence-tab";

vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/product-intelligence.api");
vi.mock("@/services/api/products.api");

const ALL = { fullAccess: true, codes: new Set<string>() };
const mocked = vi.mocked(api);

beforeEach(() => {
  mocked.getIntelligenceOptions.mockResolvedValue(options);
  mocked.getProductIntelligence.mockResolvedValue(intelligence());
  mocked.getIntelligenceHistory.mockResolvedValue(page([]));
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

const open = (permissions: Parameters<typeof renderWithPermissions>[1] = EDITOR, isDeleted = false) =>
  renderWithPermissions(<ProductIntelligenceTab productId={PRODUCT_ID} isDeleted={isDeleted} />, permissions);
const form = () => screen.findByRole("form", { name: "Product Intelligence" });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

describe("states", () => {
  it("shows every section of the product intelligence", async () => {
    open();
    await form();
    for (const name of [
      "Skin Suitability", "Ingredients and Allergens", "Routine Configuration", "Warnings and Restrictions", "Product Compatibility",
      "Similar Products", "Complementary Products", "Recommendation Settings",
    ]) {
      expect(screen.getByRole("region", { name })).toBeTruthy();
    }
    expect(screen.getByRole("heading", { name: "Data Completeness" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Review and Approval" })).toBeTruthy();
  });

  it("shows loading, then a load failure that can be retried", async () => {
    mocked.getProductIntelligence.mockRejectedValueOnce(new ApiError("down", 503));
    open();
    expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await form()).toBeTruthy();
  });

  it("explains a permission error without offering a useless retry", async () => {
    mocked.getProductIntelligence.mockRejectedValue(new ApiError("Forbidden", 403));
    open();
    expect((await screen.findByRole("alert")).textContent).toContain("does not have permission");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("keeps completeness, review and both eligibilities apart", async () => {
    open();
    await form();
    const routine = screen.getByRole("region", { name: "Routine" });
    expect(within(routine).getAllByText("Not eligible").length).toBeGreaterThan(0);
    expect(routine.textContent).toContain("Complete ingredient list");
    expect(routine.textContent).toContain("Not approved");
    expect(within(screen.getByRole("region", { name: "Recommendations" })).getByText("Eligible")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("says that no rule is not the same as compatible", async () => {
    open();
    await form();
    expect(screen.getByRole("region", { name: "Product Compatibility" }).textContent).toContain("does not mean it is compatible");
  });
});

describe("editing", () => {
  it("saves only the changed fields with the version that was edited", async () => {
    mocked.updateProductIntelligence.mockResolvedValue(intelligence({ intelligence: { ...intelligence().intelligence, careClass: "FACE_SKINCARE", skinTypeIds: [uid(11)] } }));
    open();
    await form();
    fireEvent.change(screen.getByLabelText("Classification"), { target: { value: "FACE_SKINCARE" } });
    fireEvent.click(await screen.findByRole("button", { name: "Oily" }));
    save();
    await waitFor(() => expect(api.updateProductIntelligence).toHaveBeenCalledWith(PRODUCT_ID, 0, { careClass: "FACE_SKINCARE", skinTypeIds: [uid(11)] }));
    expect(api.replaceProductRelations).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("You have unsaved changes")).toBeNull());
  });

  it("adds an ingredient found by search and keeps the list partial until the admin says otherwise", async () => {
    const found = { id: uid(72), nameEn: "Test ingredient B", nameAr: null, aliases: ["Alias B"], groups: [], isAllergen: false } as unknown as Ingredient;
    mocked.getIngredients.mockResolvedValue(page([found]));
    open();
    await form();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search ingredients by name or alias" }), { target: { value: "alias" } });
    fireEvent.click(await screen.findByRole("button", { name: /Test ingredient B/ }));
    expect(within(screen.getByRole("list", { name: "Ingredients of this product" })).getByText("Test ingredient B")).toBeTruthy();
    expect((screen.getByLabelText("Ingredient list status") as HTMLSelectElement).value).toBe("PARTIAL");
    expect(mocked.getIngredients).toHaveBeenCalledWith(expect.objectContaining({ search: "alias", isActive: true }));
  });

  it("stops contradictory data before it is sent", async () => {
    open();
    await form();
    fireEvent.change(screen.getByLabelText("How often"), { target: { value: "WEEKLY_LIMIT" } });
    save();
    expect(await screen.findByText("Enter how many times a week the product may be used")).toBeTruthy();
    expect(screen.getByLabelText("Maximum uses per week").getAttribute("aria-invalid")).toBe("true");
    expect(api.updateProductIntelligence).not.toHaveBeenCalled();
  });

  it("shows field errors sent back by the API", async () => {
    mocked.updateProductIntelligence.mockRejectedValue(new ApiError("Invalid", 422, "VALIDATION_ERROR", [{ path: "routineStepId", message: "The selected routine step does not exist or is inactive" }]));
    open();
    await form();
    await screen.findByRole("option", { name: "Cleanser" });
    fireEvent.change(screen.getByLabelText("Routine step"), { target: { value: uid(41) } });
    save();
    await waitFor(() => expect(screen.getByLabelText("Routine step").getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByText("You have unsaved changes")).toBeTruthy();
  });

  it("warns before an edit withdraws an approval, and not for harmless edits", async () => {
    mocked.getProductIntelligence.mockResolvedValue(approved());
    open();
    await form();
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "7" } });
    expect(screen.queryByText(/withdraw the current approval/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Sensitive skin"), { target: { value: "NOT_SUITABLE" } });
    expect(screen.getByText(/withdraw the current approval/)).toBeTruthy();
  });

  it("does not overwrite someone else's change: it asks to reload first", async () => {
    mocked.updateProductIntelligence.mockRejectedValue(new ApiError("Stale", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
    open();
    await form();
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "7" } });
    save();
    const reload = await screen.findByRole("button", { name: "Reload latest version" });
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);
    mocked.getProductIntelligence.mockResolvedValue(approved());
    fireEvent.click(reload);
    await waitFor(() => expect((screen.getByLabelText("Classification") as HTMLSelectElement).value).toBe("FACE_SKINCARE"));
    expect(screen.queryByText("You have unsaved changes")).toBeNull();
  });

  it("links a complementary product and saves it with the version returned by the first save", async () => {
    vi.mocked(getProducts).mockResolvedValue(page([{ id: OTHER_ID, name: "Test Cream", nameEn: "Test Cream", nameAr: null, sku: "T-2" }]) as never);
    const draft = intelligence();
    const first = intelligence({ intelligence: { ...draft.intelligence, adminPriority: 3 }, review: { ...draft.review, version: 1 } });
    mocked.updateProductIntelligence.mockResolvedValue(first);
    mocked.replaceProductRelations.mockRejectedValueOnce(new ApiError("An approved rule blocks these products from being used together", 422));
    open();
    await form();
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "3" } });
    const section = screen.getByRole("region", { name: "Complementary Products" });
    fireEvent.change(within(section).getByRole("searchbox"), { target: { value: "cream" } });
    fireEvent.click(await within(section).findByRole("button", { name: /Test Cream/ }));
    save();
    await waitFor(() =>
      expect(api.replaceProductRelations).toHaveBeenCalledWith(PRODUCT_ID, 1, { similar: [], complementary: [{ productId: OTHER_ID, priority: 0, isActive: true }] })
    );
    // The refused link stays on screen as unsaved; the first half is already stored and is not sent again.
    expect(await screen.findByText("An approved rule blocks these products from being used together")).toBeTruthy();
    expect(within(section).getByText("Test Cream")).toBeTruthy();
    mocked.replaceProductRelations.mockResolvedValue(first);
    save();
    await waitFor(() => expect(api.replaceProductRelations).toHaveBeenCalledTimes(2));
    expect(api.updateProductIntelligence).toHaveBeenCalledTimes(1);
  });
});

describe("permissions and review", () => {
  it("lets a viewer read but not edit, submit or approve", async () => {
    mocked.getProductIntelligence.mockResolvedValue(approved());
    open(VIEWER);
    await form();
    expect((screen.getByLabelText("Classification").closest("fieldset") as HTMLFieldSetElement).disabled).toBe(true);
    expect(screen.getByText(/editing needs the product update permission/)).toBeTruthy();
    for (const name of [/Submit/, "Approve", "Request revision", "Fill from a template or product"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("does not offer approval to an editor without the approval permission", async () => {
    const pending = approved();
    mocked.getProductIntelligence.mockResolvedValue({ ...pending, review: { ...pending.review, status: "PENDING_REVIEW", approvalCurrent: false } });
    open(EDITOR);
    await form();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.getByText(/needs the “Approve product intelligence” permission/)).toBeTruthy();
  });

  it("approves the exact version on screen and states what an approval is not", async () => {
    const pending = approved();
    mocked.getProductIntelligence.mockResolvedValue({ ...pending, review: { ...pending.review, status: "PENDING_REVIEW", approvalCurrent: false } });
    mocked.transitionReview.mockResolvedValue(approved());
    open(APPROVER);
    await form();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    const dialog = screen.getByRole("dialog", { name: "Approve product intelligence" });
    expect(dialog.textContent).toContain("does not certify the product medically");
    fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(api.transitionReview).toHaveBeenCalledWith(PRODUCT_ID, "approve", 5, null));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("requires a reason for a revision", async () => {
    mocked.getProductIntelligence.mockResolvedValue(approved());
    open(APPROVER);
    await form();
    fireEvent.click(screen.getByRole("button", { name: "Request revision" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Request revision" }));
    expect(within(dialog).getByText("Explain what needs to change")).toBeTruthy();
    expect(api.transitionReview).not.toHaveBeenCalled();
  });

  it("lists what is missing when a submission is refused", async () => {
    const draft = intelligence();
    mocked.getProductIntelligence.mockResolvedValue({ ...draft, review: { ...draft.review, version: 1 } });
    mocked.transitionReview.mockRejectedValue(new ApiError("Required information is missing", 422, "UNPROCESSABLE", [], { missingFields: ["ALLERGENS"] }));
    open(ALL);
    await form();
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Submit for review" }));
    expect(await within(screen.getByRole("dialog")).findByText(/Allergen statement/)).toBeTruthy();
  });

  it("asks to save first instead of submitting an older version", async () => {
    const draft = intelligence();
    mocked.getProductIntelligence.mockResolvedValue({ ...draft, review: { ...draft.review, version: 1 } });
    open();
    await form();
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "2" } });
    expect((screen.getByRole("button", { name: "Submit for review" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is read-only for a deleted product, even for a super admin", async () => {
    mocked.getProductIntelligence.mockResolvedValue(approved());
    open(ALL, true);
    await form();
    expect(screen.getByText(/This product was deleted/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request revision" })).toBeNull();
  });
});

describe("Arabic", () => {
  it("switches texts, option names and direction, and remembers the choice", async () => {
    mocked.getProductIntelligence.mockResolvedValue(approved());
    open();
    fireEvent.click(await screen.findByRole("button", { name: "العربية" }));
    const arabic = await screen.findByRole("form", { name: "ذكاء المنتج" });
    expect(arabic.closest("[dir]")!.getAttribute("dir")).toBe("rtl");
    expect(arabic.closest("[lang]")!.getAttribute("lang")).toBe("ar");
    expect((await screen.findByRole("button", { name: "دهنية" })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("مكوّن اختبار أ")).toBeTruthy();
    expect(screen.getByLabelText("طريقة الاستخدام بالإنجليزية").getAttribute("dir")).toBe("ltr");
    expect(window.localStorage.getItem("ore-intelligence-language")).toBe("ar");
    // A name without an Arabic translation falls back to English rather than being blank.
    expect(screen.getByRole("button", { name: "Glow" })).toBeTruthy();
  });

  it("shows validation in Arabic", async () => {
    act(() => setIntelligenceLanguage("ar"));
    open();
    await screen.findByRole("form", { name: "ذكاء المنتج" });
    fireEvent.change(screen.getByLabelText("القيود"), { target: { value: "HAS_RESTRICTIONS" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ التغييرات" }));
    expect(await screen.findByText("اشرح القيود")).toBeTruthy();
    expect(api.updateProductIntelligence).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { setIntelligenceLanguage } from "@/features/product-intelligence/language";
import { options } from "@/features/product-intelligence/test-fixtures";
import * as intelligence from "@/services/api/product-intelligence.api";
import { getProducts } from "@/services/api/products.api";
import * as api from "@/services/api/recommendations.api";
import { ApiError } from "@/types/api-error";
import { SECTIONS, type RecommendationConfig, type RecommendationPreview, type RecommendationSettings, type RecommendationStatus } from "@/types/recommendations";
import { RecommendationsView } from "./recommendations-view";

const toast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/recommendations.api");
vi.mock("@/services/api/product-intelligence.api");
vi.mock("@/services/api/products.api", () => ({ getProducts: vi.fn() }));

const mocked = vi.mocked(api);
const MANAGER = { fullAccess: false, codes: new Set(["SETTINGS_VIEW", "SETTINGS_UPDATE", "PRODUCTS_VIEW"]) };

const config: RecommendationConfig = {
  sections: Object.fromEntries(SECTIONS.map((section) => [section, true])) as RecommendationConfig["sections"],
  weights: { profile: 35, similarity: 25, behaviour: 20, popularity: 10, priority: 10 },
  eventPoints: { view: 1, repeatedView: 3, search: 2, wishlist: 6, cart: 7, positiveRating: 5, purchase: 10 },
  halfLifeDays: { browsing: 14, intent: 30, purchase: 120 }, notInterestedDays: 180, popularityWindowDays: 90,
  boughtTogether: { minOrders: 5, minCustomers: 3, minLift: 1.5 }, limits: { candidates: 300, itemsPerSection: 12 }, retention: { days: 180, deleteExpired: false },
};
const settings = (version = 2, value = config): RecommendationSettings => ({ version, config: value, defaults: config, limits: { maxPriorityWeight: 10 }, updatedAt: "2026-12-01T10:00:00.000Z", updatedBy: { id: "a", fullName: "Sara" } });
const status = (over: Partial<RecommendationStatus> = {}): RecommendationStatus => ({
  released: false, refresh: { lastRefreshAt: null, running: false, nextRunAt: null, lastError: null, productsWithTotals: 0, boughtTogetherPairs: 0 },
  usage: { days: 30, purchaseAttributionDays: 7, sections: [{ section: "POPULAR", impressions: 1200, clicks: 40, cartAdds: 5, purchases: 2 }] }, ...over,
});
const product = (id: string, nameEn: string) => ({ id, name: nameEn, nameEn, nameAr: `${nameEn} ع`, sku: null });
const reasons = [{ code: "MATCHES_SKIN_TYPE", textEn: "Suits your skin type", textAr: "مناسب لنوع بشرتك" }];
const preview: RecommendationPreview = {
  synthetic: true, viewer: { state: "ON", profileUsed: true, activityUsed: true }, settingsVersion: null, limits: { candidates: 300, itemsPerSection: 8, rowsShown: 50 }, missing: ["ALLERGIES_UNKNOWN"], fallback: false,
  excludedByReason: [{ code: "NOT_FOR_SENSITIVE_SKIN", count: 7 }],
  weights: { profile: 50, similarity: 0, behaviour: 0, popularity: 25, priority: 10 },
  result: { titleEn: "Recommended for you", titleAr: "مقترح لك", basis: "PROFILE", personalized: true, items: [{ product: product("p1", "Test wash"), reasons }] },
  candidates: [{ product: product("p1", "Test wash"), score: 41.26, signals: { profile: 0.8, similarity: 0, behaviour: 0, popularity: 0.05, priority: 0 }, reasons }], candidateCount: 1,
  excluded: [{ product: product("p2", "Test scrub"), reasons: ["NOT_FOR_SENSITIVE_SKIN", "ALLERGENS_NOT_KNOWN"] }], excludedCount: 9,
};

beforeEach(() => {
  mocked.getRecommendationSettings.mockResolvedValue(settings());
  mocked.getRecommendationStatus.mockResolvedValue(status());
  vi.mocked(intelligence.getIntelligenceOptions).mockResolvedValue(options);
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
async function open(permissions: Parameters<typeof renderWithPermissions>[1] = MANAGER) {
  renderWithPermissions(<RecommendationsView />, permissions);
  await screen.findByText("Last saved", { exact: false });
  await screen.findByText("Personal suggestions are not released");
}

describe("RecommendationsView", () => {
  it("saves only shares that add up to 100, naming the version they were based on", async () => {
    mocked.saveRecommendationSettings.mockResolvedValue(settings(3));
    await open();
    expect(button("Save settings").disabled).toBe(true);
    type("Popularity", "20");
    expect(screen.getByText("Together: 110", { exact: false })).toBeTruthy();
    expect(button("Save settings").disabled).toBe(true);
    expect(button("Show the recommendations").disabled).toBe(true);
    type("Skin profile", "25");
    fireEvent.click(screen.getByLabelText("Buy again"));
    fireEvent.click(button("Save settings"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Recommendation settings saved"));
    expect(mocked.saveRecommendationSettings).toHaveBeenCalledWith(2, { ...config, weights: { ...config.weights, popularity: 20, profile: 25 }, sections: { ...config.sections, BUY_AGAIN: false } });
    expect(screen.queryByText("You have unsaved changes", { exact: false })).toBeNull();
  });

  it("does not take an emptied number for zero", async () => {
    await open();
    type("Orders at least", "");
    expect(screen.getByText("Enter a number")).toBeTruthy();
    expect(button("Save settings").disabled).toBe(true);
    fireEvent.click(button("Undo changes"));
    expect(field("Orders at least").value).toBe("5");
  });

  it("keeps the changes when they are refused or someone else saved first", async () => {
    mocked.saveRecommendationSettings.mockRejectedValueOnce(new ApiError("Validation failed", 422, "VALIDATION_ERROR", [{ path: "config.boughtTogether.minOrders", message: "Too low" }]));
    await open();
    type("Orders at least", "4");
    fireEvent.click(button("Save settings"));
    expect((await screen.findAllByText("Too low")).length).toBeGreaterThan(0);
    expect(field("Orders at least").getAttribute("aria-invalid")).toBe("true");
    expect(field("Orders at least").value).toBe("4");

    mocked.saveRecommendationSettings.mockRejectedValueOnce(new ApiError("Changed", 409, "CONFLICT", [], { reason: "STALE_VERSION" }));
    fireEvent.click(button("Save settings"));
    fireEvent.click(await screen.findByRole("button", { name: "Load the latest settings" }));
    await waitFor(() => expect(field("Orders at least").value).toBe("5"));
  });

  it("only shows the settings without the permission to change them, and offers no trial without product access", async () => {
    await open({ fullAccess: false, codes: new Set(["SETTINGS_VIEW"]) });
    expect(field("Skin profile").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
    expect(screen.getByText("Trying it out needs", { exact: false })).toBeTruthy();
  });

  it("tries unsaved settings with a made-up customer and explains the result in both languages", async () => {
    mocked.previewRecommendations.mockResolvedValue(preview);
    vi.mocked(getProducts).mockResolvedValue({ items: [product("v1", "Seen cream")], pagination: { page: 1, limit: 8, totalItems: 1, totalPages: 1 } } as never);
    await open();
    type("Products per section", "8");
    const viewed = within(screen.getByRole("group", { name: "Viewed" }));
    fireEvent.change(viewed.getByRole("searchbox"), { target: { value: "seen" } });
    fireEvent.click(await viewed.findByRole("button", { name: /Seen cream/ }));
    fireEvent.click(button("Show the recommendations"));
    expect((await screen.findAllByText("Test wash")).length).toBe(2);
    expect(mocked.previewRecommendations).toHaveBeenCalledWith({
      config: { ...config, limits: { ...config.limits, itemsPerSection: 8 } },
      viewer: "CUSTOMER",
      profile: { ageRange: "AGE_25_35", skinTypeId: null, sensitivity: "LOW", concernIds: [], goalIds: [], allergyIngredientIds: [], complexity: "BASIC", budget: null },
      activity: { viewed: ["v1"], wishlisted: [], purchased: [], notInterested: [] },
    });
    expect(screen.getByText("41.3")).toBeTruthy();
    expect(screen.getByText("Made-up customer")).toBeTruthy();
    expect(screen.getByText("With your unsaved settings")).toBeTruthy();
    expect(screen.getByText("Not known about this customer: allergies not known")).toBeTruthy();
    expect(screen.getByText(/Reasons, by number of products: .+ \(7\)/)).toBeTruthy();
    expect(screen.getByText("Not confirmed for sensitive skin, Ingredients or allergens not completely known")).toBeTruthy();
    act(() => setIntelligenceLanguage("ar"));
    expect(screen.getAllByText("مقترح لك").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Test wash ع").length).toBe(2);
  });

  it("tries a customer without a profile with the saved settings, and says when nothing would be shown", async () => {
    mocked.previewRecommendations.mockResolvedValue({ ...preview, result: null, candidates: [], candidateCount: 0, excluded: [], excludedCount: 0 });
    await open();
    fireEvent.click(screen.getByLabelText("The customer has a skin profile"));
    expect(screen.queryByLabelText("Skin type")).toBeNull();
    fireEvent.click(button("Show the recommendations"));
    expect(await screen.findByText("No products to show. The section would stay hidden.")).toBeTruthy();
    expect(mocked.previewRecommendations).toHaveBeenCalledWith({ viewer: "CUSTOMER", profile: null, activity: { viewed: [], wishlisted: [], purchased: [], notInterested: [] } });
  });

  it("fills in ready-made customers: a guest is tried without a profile and without activity", async () => {
    mocked.previewRecommendations.mockResolvedValue({ ...preview, settingsVersion: 2, missing: ["NOT_SIGNED_IN"], fallback: true });
    await open();
    fireEvent.click(button("Declined personal suggestions"));
    expect((screen.getByRole("checkbox", { name: "Declined personal suggestions" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(button("Show the recommendations"));
    await screen.findByText("With settings version 2");
    expect(mocked.previewRecommendations).toHaveBeenLastCalledWith(expect.objectContaining({ viewer: "CUSTOMER", profile: expect.objectContaining({ personalization: "DECLINED" }) }));
    expect(screen.getByText(/the general list is shown under its own name/)).toBeTruthy();

    fireEvent.click(button("Not signed in"));
    expect(screen.queryByText("With settings version 2")).toBeNull();
    expect(screen.queryByRole("group", { name: "Viewed" })).toBeNull();
    fireEvent.click(button("Show the recommendations"));
    await screen.findByText("With settings version 2");
    expect(mocked.previewRecommendations).toHaveBeenLastCalledWith({ viewer: "GUEST", profile: null, activity: { viewed: [], wishlisted: [], purchased: [], notInterested: [] } });
  });

  it("shows the state of the totals and asks for an update", async () => {
    mocked.getRecommendationStatus.mockResolvedValue(status({ refresh: { lastRefreshAt: "2026-12-20T10:00:00.000Z", running: false, nextRunAt: null, lastError: "Timeout", productsWithTotals: 4, boughtTogetherPairs: 2 } }));
    mocked.refreshRecommendations.mockResolvedValue({ message: "ok" });
    await open();
    expect(screen.getByText("The last update failed", { exact: false })).toBeTruthy();
    expect(screen.getByRole("row", { name: "Popular products 1,200 40 5 2", hidden: true })).toBeTruthy();
    fireEvent.click(button("Update now"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("The totals will be updated shortly"));
    expect(mocked.getRecommendationStatus).toHaveBeenCalledTimes(2);
  });

  it("offers another try when the settings cannot be loaded", async () => {
    mocked.getRecommendationSettings.mockRejectedValueOnce(new ApiError("Down", 500));
    renderWithPermissions(<RecommendationsView />, MANAGER);
    fireEvent.click(await screen.findByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByText("Last saved", { exact: false })).toBeTruthy();
  });
});

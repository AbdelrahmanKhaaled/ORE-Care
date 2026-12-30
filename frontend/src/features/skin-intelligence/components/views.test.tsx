import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { setIntelligenceLanguage } from "@/features/product-intelligence/language";
import { options, page, summary, uid } from "@/features/product-intelligence/test-fixtures";
import * as intelligence from "@/services/api/product-intelligence.api";
import { getProducts } from "@/services/api/products.api";
import { refreshRecommendations } from "@/services/api/recommendations.api";
import * as api from "@/services/api/skin-intelligence.api";
import { ApiError } from "@/types/api-error";
import { SECTIONS } from "@/types/recommendations";
import type { IntelligenceHealth, IntelligenceJob, IntelligenceOverview, QuestionnaireAnalytics, RecommendationAnalytics, RoutineAnalytics, SectionUse } from "@/types/skin-intelligence";
import { QuestionnaireView, RecommendationAnalyticsView, RoutineAnalyticsView } from "./analytics-views";
import { ApprovalsView, ReadinessView } from "./catalogue-views";
import { HealthView } from "./health-view";
import { OverviewView } from "./overview-view";
import { SectionNav } from "./section-nav";

const { toast, router, address } = vi.hoisted(() => ({
  toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  router: { replace: vi.fn(), push: vi.fn() },
  address: { path: "/skin-intelligence", search: "" },
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => address.path, useSearchParams: () => new URLSearchParams(address.search) }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/skin-intelligence.api");
vi.mock("@/services/api/product-intelligence.api");
vi.mock("@/services/api/products.api", () => ({ getProducts: vi.fn() }));
vi.mock("@/services/api/recommendations.api");
vi.mock("@/features/brands/hooks/use-brands", () => ({ useBrands: () => ({ data: { items: [{ id: "b1", name: "Brand", nameEn: "Test brand", nameAr: "علامة" }] } }) }));
vi.mock("@/features/categories/hooks/use-categories", () => ({ useCategories: () => ({ data: { items: [{ id: "c1", name: "Category", nameEn: "Test category", nameAr: "فئة" }] } }) }));
/** Drawn by the browser tests; the same numbers are in the table below it. */
vi.mock("./series-chart", () => ({ default: () => null }));
vi.mock("@/features/skin-routine/components/coverage-card", () => ({ CoverageCard: () => <p>coverage</p> }));
vi.mock("@/features/skin-questionnaire/components/questionnaire-panel", () => ({ QuestionnairePanel: () => <p>questions editor</p> }));

const mocked = vi.mocked(api);
const can = (...codes: string[]) => ({ fullAccess: false, codes: new Set(codes) });
const ANALYST = can("ANALYTICS_VIEW");
const period = { from: "2026-12-01", to: "2026-12-03", interval: "day", timezone: "UTC" } as const;

const overview: IntelligenceOverview = {
  countedAt: "2026-12-29T10:00:00.000Z",
  catalogue: {
    total: 1200, active: 1100, classified: 900, faceSkincare: 400, complete: 300, pendingReview: 12, approved: 250, needsRevision: 3, draft: 600, withdrawn: 4, withdrawnByErp: 3, withdrawnBySharedData: 1,
    routineEligible: 200, recommendationEligible: 1050, missingIngredients: 77, missingCompatibility: 41, approvedRules: 5,
  },
  release: {
    skinRoutine: false, personalizedRecommendations: false, alwaysOn: ["GENERAL_SECTIONS", "TOTALS_REFRESH"],
    gates: { measured: [{ code: "APPROVED_ROUTINE_PRODUCTS", met: true, value: 200 }, { code: "TOTALS_UP_TO_DATE", met: false, value: null }], owner: [{ code: "PRIVACY_NOTICE" }] },
  },
  refresh: { lastRefreshAt: "2026-12-29T09:00:00.000Z", nextRunAt: null, stale: false, running: false }, retention: { days: 180, deletesExpired: false },
};
const none: SectionUse = { views: 0, clickedViews: 0, clicks: 0, productImpressions: 0, cartAdds: 0, orders: 0, items: 0, units: 0, revenue: 0, viewClickRate: null, productClickRate: null, cartAddRate: null };
const used: SectionUse = { ...none, views: 1000, clickedViews: 125, clicks: 140, cartAdds: 20, orders: 6, items: 7, units: 8, revenue: 512.5, viewClickRate: 0.125 };
const recommendations = (over: Partial<RecommendationAnalytics> = {}): RecommendationAnalytics => ({
  period, currency: "SAR", availableFrom: "2026-12-02", freshness: { lastRefreshAt: null, stale: false, recalculatedDays: 30 }, attribution: { cartHours: 24, orderDays: 7, rule: "LAST_CLICK_SAME_PRODUCT" },
  totals: used, audiences: [{ ...used, audience: "GENERAL" }, { ...none, audience: "PERSONAL" }],
  sections: SECTIONS.map((section) => ({ ...(section === "POPULAR" ? used : none), section, personal: none, general: used, answers: null })),
  series: [{ start: "2026-12-01", views: null, clicks: null, orders: null, revenue: null }, { start: "2026-12-02", views: 600, clicks: 90, orders: 4, revenue: 300 }, { start: "2026-12-03", views: 400, clicks: 50, orders: 2, revenue: 212.5 }],
  answers: { availableFrom: "2026-12-02", forYou: { requests: 50, personal: 30, general: 15, omitted: 5, generalShare: 0.3 }, exclusions: [{ reason: "OUT_OF_STOCK", count: null }] },
  notInterested: 9, coverage: { activeProducts: 1100, productsWithSales: 500, productsBoughtTogether: 60, boughtTogetherShare: 0.0545, boughtTogetherLinks: 100, popularityRefreshedAt: null }, ...over,
});
const routines: RoutineAnalytics = {
  period, requests: { availableFrom: "2026-12-02", attempts: 40, repeated: 2, succeeded: 30, successRate: 0.75, outcomes: [{ outcome: "COMPLETE", count: 30 }, { outcome: "BLOCKED", count: 10 }], blockedBy: [{ reason: "NO_PROFILE", count: 10 }] },
  saved: { availableFrom: "2026-10-01", total: 31, customers: 28, made: 30, regenerated: 2, replacements: 1, complete: 25, partial: 6, basic: 20, full: 11, periods: [{ period: "MORNING", routines: 31, withProducts: 31, requiredSteps: 90, filledSteps: 81, filledShare: 0.9 }, { period: "NIGHT", routines: 31, withProducts: 30, requiredSteps: 60, filledSteps: 30, filledShare: 0.5 }] },
  series: [{ start: "2026-12-01", made: 0, replacements: 0 }, { start: "2026-12-02", made: 30, replacements: 1 }, { start: "2026-12-03", made: 0, replacements: 0 }],
  cart: { availableFrom: "2026-12-02", productsAdded: 14 }, reminders: { availableFrom: null, sent: 0, failed: 0, outcomes: [] }, current: { active: 26, withReminders: 12, stale: 3, staleBecause: [{ reason: "PROFILE_CHANGED", count: 3 }] },
};
const questionnaire: QuestionnaireAnalytics = {
  period, smallCohort: 10, submitted: { availableFrom: "2026-11-01", submissions: 60, customers: 55, firstTime: 50, updates: 10 },
  series: [{ start: "2026-12-01", submissions: 20 }, { start: "2026-12-02", submissions: 40 }, { start: "2026-12-03", submissions: 0 }],
  unavailable: [{ metric: "STARTED", reason: "NOT_RECORDED" }, { metric: "COMPLETION_RATE", reason: "NOT_RECORDED" }],
  current: { profiles: 300, complete: 240, completeShare: 0.8, versions: [{ version: 1, count: 280 }, { version: null, count: 20 }], missing: [{ question: "allergies", count: null }], permission: [{ status: "GRANTED", count: 200 }, { status: "NOT_ASKED", count: 100 }] },
};
const health = (over: Partial<IntelligenceHealth> = {}): IntelligenceHealth => ({
  checkedAt: "2026-12-29T10:00:00.000Z", attention: [], features: { skinRoutine: false, personalizedRecommendations: false },
  refresh: { lastRefreshAt: "2026-12-29T09:00:00.000Z", stale: false, durationMs: 5700, steps: { popularity: 1200 }, failuresSince: 0, lastFailureAt: null, running: false, interrupted: false, nextRunAt: null, productsWithTotals: 4, boughtTogetherPairs: 2, failed: false },
  queues: [{ type: "RECOMMENDATION_REFRESH", waiting: 1, running: 0, done: 20, failed: 1, cancelled: 0, overdue: 0, interrupted: 0 }], reminders: { nextAt: null }, analytics: { sectionsComputedAt: null, sectionsLastDay: null, countersUpdatedAt: null }, worker: { paused: false, polling: true }, ...over,
});
const job = (id: string, over: Partial<IntelligenceJob> = {}): IntelligenceJob => ({ id, type: "RECOMMENDATION_REFRESH", status: "DEAD", runAt: "2026-12-29T09:00:00.000Z", attempts: 5, maxAttempts: 5, note: "ERROR", retryable: true, updatedAt: "2026-12-29T09:00:00.000Z", completedAt: null, ...over });
const products = [{ id: uid(1), name: "Test Serum", nameEn: "Test Serum", nameAr: "سيروم", sku: "T-1" }, { id: uid(2), name: "Test Wash", nameEn: "Test Wash", nameAr: "غسول", sku: "T-2" }];

beforeEach(() => {
  address.path = "/skin-intelligence";
  address.search = "";
  mocked.getIntelligenceOverview.mockResolvedValue(overview);
  mocked.getRecommendationAnalytics.mockResolvedValue(recommendations());
  mocked.getRecommendedProducts.mockResolvedValue({ ...page([{ product: products[0]!, impressions: 200, clicks: 20, clickRate: 0.1, cartAdds: 3, purchases: 1 }]) });
  mocked.getRoutineAnalytics.mockResolvedValue(routines);
  mocked.getQuestionnaireAnalytics.mockResolvedValue(questionnaire);
  mocked.getIntelligenceHealth.mockResolvedValue(health());
  mocked.getIntelligenceJobs.mockResolvedValue(page([job("j1"), job("j2", { status: "SUCCEEDED", note: null, retryable: false })]) as never);
  vi.mocked(intelligence.getIntelligenceOptions).mockResolvedValue(options);
  vi.mocked(intelligence.getIntelligenceSummaries).mockResolvedValue([
    summary(uid(1), { reviewStatus: "NEEDS_REVISION", reviewNote: "Check the label", approvalWithdrawnBy: "ERP_IDENTITY", missingFields: ["INGREDIENTS"] }),
    summary(uid(2), { missingFields: [], routineEligibility: { eligible: true, reasons: [], blockedSkinTypeIds: [] } as never }),
  ]);
  vi.mocked(getProducts).mockResolvedValue(page(products) as never);
});
afterEach(() => {
  act(() => setIntelligenceLanguage("en"));
  cleanup();
  vi.clearAllMocks();
});

const region = (name: string | RegExp) => within(screen.getByRole("region", { name }));

describe("navigation", () => {
  const names = () => screen.queryAllByRole("link").map((link) => link.textContent);

  it("lists only the pages an admin may open, and marks the current one", () => {
    address.path = "/skin-intelligence/routine-analytics";
    renderWithPermissions(<SectionNav />, ANALYST);
    expect(names()).toEqual(["Overview", "Questionnaire", "Routine analytics", "Recommendation analytics"]);
    expect(screen.getByRole("link", { current: "page" }).textContent).toBe("Routine analytics");
    cleanup();
    renderWithPermissions(<SectionNav />, can("SKIN_OPERATIONS_MANAGE"));
    expect(names()).toEqual(["Overview", "System health"]);
    cleanup();
    renderWithPermissions(<SectionNav />, { fullAccess: true, codes: new Set() });
    expect(names().length).toBe(11);
  });

  it("brings the open page into view, also in browsers whose scrolling returns a promise", () => {
    const scroll = vi.fn(() => Promise.resolve());
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scroll });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      address.path = "/skin-intelligence/health";
      const view = renderWithPermissions(<SectionNav />, { fullAccess: true, codes: new Set() });
      expect(scroll.mock.contexts).toEqual([screen.getByRole("link", { name: "System health" })]);
      expect(() => view.unmount()).not.toThrow();
      expect(errors).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });
});

describe("overview", () => {
  it("links every count to its list, and shows the switches without a way to change them", async () => {
    renderWithPermissions(<OverviewView />, can("PRODUCTS_VIEW", "ANALYTICS_VIEW"));
    const card = await screen.findByRole("link", { name: /Waiting for review\s*12/ });
    expect(card.getAttribute("href")).toBe("/skin-intelligence/approvals?queue=waiting");
    expect(screen.getByRole("link", { name: /Ingredients missing\s*77/ }).getAttribute("href")).toBe("/skin-intelligence/approvals?queue=ingredients");
    const release = region("Release status");
    expect(release.getAllByText("Off").length).toBe(2);
    expect(release.queryAllByRole("button")).toEqual([]);
    expect(release.queryAllByRole("switch")).toEqual([]);
    const gates = region("Before customers may use it");
    expect(gates.getByText("Met (200)")).toBeTruthy();
    expect(gates.getByText("Not met")).toBeTruthy();
    expect(gates.getByText("Open")).toBeTruthy();
    expect(gates.queryAllByRole("checkbox")).toEqual([]);
    expect(await screen.findByText("Questionnaires saved")).toBeTruthy();
  });

  it("asks only for what the admin may see, and names the missing permission", async () => {
    renderWithPermissions(<OverviewView />, can("SETTINGS_VIEW"));
    expect(screen.getByText(/needs the “View Products” permission/)).toBeTruthy();
    expect(screen.getByText(/needs the “View Analytics” permission/)).toBeTruthy();
    expect(mocked.getIntelligenceOverview).not.toHaveBeenCalled();
    expect(mocked.getRoutineAnalytics).not.toHaveBeenCalled();
  });

  it("does not call unknown numbers zero", async () => {
    mocked.getRecommendationAnalytics.mockResolvedValue(recommendations({ availableFrom: null, totals: none }));
    renderWithPermissions(<OverviewView />, ANALYST);
    const card = await screen.findByRole("link", { name: /Sections seen/ });
    expect(card.textContent).toContain("—");
    expect(card.textContent).toContain("Nothing has been recorded yet");
  });
});

describe("catalogue readiness", () => {
  it("takes its filters from the address and shows what is missing and why", async () => {
    address.search = "missingField=INGREDIENTS&brandId=b1&unknown=x";
    renderWithPermissions(<ReadinessView />, can("PRODUCTS_VIEW"));
    const link = await screen.findByRole("link", { name: "Open Test Serum" });
    expect(link.getAttribute("href")).toBe(`/products/${uid(1)}?tab=intelligence`);
    expect(getProducts).toHaveBeenCalledWith({ page: 1, limit: 20, missingField: "INGREDIENTS", brandId: "b1" });
    const row = link.closest("tr")!;
    await waitFor(() => expect(row.textContent).toContain("Changed by the ERP"));
    expect(row.textContent).toContain("Note: Check the label");
    expect(screen.getByRole("link", { name: "Open Test Wash" }).closest("tr")!.textContent).toContain("Usable everywhere");
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: "c1" } });
    expect(router.replace).toHaveBeenLastCalledWith("/skin-intelligence/readiness?categoryId=c1&brandId=b1&missingField=INGREDIENTS", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(router.replace).toHaveBeenLastCalledWith("/skin-intelligence/readiness", { scroll: false });
  });

  it("says when nothing matches, and offers another try when loading fails", async () => {
    vi.mocked(getProducts).mockRejectedValueOnce(new ApiError("Down", 500));
    renderWithPermissions(<ReadinessView />, can("PRODUCTS_VIEW"));
    vi.mocked(getProducts).mockResolvedValue(page([]) as never);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No product matches these filters")).toBeTruthy();
  });

  it("exports exactly the shown filters, and reports a refusal", async () => {
    address.search = "reviewStatus=APPROVED";
    mocked.getReport.mockRejectedValue(new ApiError("Too many products for one file", 422, "EXPORT_TOO_LARGE"));
    renderWithPermissions(<ReadinessView />, can("PRODUCTS_VIEW"));
    fireEvent.click(await screen.findByRole("button", { name: "Export CSV" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(mocked.getReport).toHaveBeenCalledWith("catalogue", { reviewStatus: "APPROVED" });
  });
});

describe("approval center", () => {
  it("opens the queue from the address; its own condition always wins and is not offered as a filter", async () => {
    address.search = "queue=ingredients&missingField=ALLERGENS&categoryId=c1";
    renderWithPermissions(<ApprovalsView />, can("PRODUCTS_VIEW", "PRODUCTS_UPDATE"));
    await screen.findByRole("link", { name: "Open Test Serum" });
    expect(getProducts).toHaveBeenCalledWith({ page: 1, limit: 20, missingField: "INGREDIENTS", categoryId: "c1" });
    expect(screen.getByRole("button", { name: "Ingredients missing", pressed: true })).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Missing" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Brand" }), { target: { value: "b1" } });
    expect(router.replace).toHaveBeenLastCalledWith(expect.stringContaining("queue=ingredients"), { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Changed by the ERP" }));
    expect(router.replace).toHaveBeenLastCalledWith("/skin-intelligence/approvals?queue=erp", { scroll: false });
  });

  it("falls back to what waits for review, and offers no approval from a list", async () => {
    address.search = "queue=constructor";
    renderWithPermissions(<ApprovalsView />, can("PRODUCTS_VIEW", "PRODUCTS_UPDATE", "PRODUCT_INTELLIGENCE_APPROVE"));
    await screen.findByRole("link", { name: "Open Test Serum" });
    expect(getProducts).toHaveBeenCalledWith({ page: 1, limit: 20, reviewStatus: "PENDING_REVIEW" });
    fireEvent.click(screen.getByRole("checkbox", { name: /Test Serum/ }));
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  });
});

describe("analytics", () => {
  it("shows recommendation use with its denominators, limits and empty days", async () => {
    renderWithPermissions(<RecommendationAnalyticsView />, ANALYST);
    expect((await screen.findAllByText("12.5%")).length).toBeGreaterThan(0);
    expect(screen.getByText("125 / 1,000")).toBeTruthy();
    const views = screen.getByRole("table", { name: "Sections seen over time", hidden: true });
    expect([...views.querySelectorAll("tbody tr")].map((row) => row.textContent)).toEqual(["1 Dec 2026Not known", "2 Dec 2026600", "3 Dec 2026400"]);
    expect(screen.getByText("Fewer than 10")).toBeTruthy();
    // without the permission to open products, the name is not a link
    expect(await screen.findByText("Test Serum")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Test Serum" })).toBeNull();
  });

  it("warns when the totals are old", async () => {
    mocked.getRecommendationAnalytics.mockResolvedValue(recommendations({ freshness: { lastRefreshAt: null, stale: true, recalculatedDays: 30 } }));
    renderWithPermissions(<RecommendationAnalyticsView />, ANALYST);
    expect(await screen.findByText(/The totals are outdated/)).toBeTruthy();
  });

  it("asks again for another period, and never for an impossible one", async () => {
    renderWithPermissions(<RoutineAnalyticsView />, ANALYST);
    expect(await screen.findByText("75%")).toBeTruthy();
    expect(screen.getByRole("row", { name: "Evening 31 50% (30 / 60)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    await waitFor(() => expect(mocked.getRoutineAnalytics).toHaveBeenCalledTimes(2));
    const range = mocked.getRoutineAnalytics.mock.calls[1]![0];
    expect((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000).toBe(6);
    fireEvent.click(screen.getByRole("button", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2099-01-01" } });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(mocked.getRoutineAnalytics).toHaveBeenCalledTimes(2);
  });

  it("does not invent what the questionnaire never recorded, and hides small groups", async () => {
    renderWithPermissions(<QuestionnaireView />, ANALYST);
    expect(await screen.findByText("how many of them finished")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Questions without an answer" })).getByText("Fewer than 10")).toBeTruthy();
    expect(screen.queryByText("questions editor")).toBeNull();
    cleanup();
    mocked.getQuestionnaireAnalytics.mockClear();
    renderWithPermissions(<QuestionnaireView />, can("SKIN_QUESTIONNAIRE_MANAGE"));
    expect(screen.getByText("questions editor")).toBeTruthy();
    expect(mocked.getQuestionnaireAnalytics).not.toHaveBeenCalled();
  });

  it("explains an empty start instead of drawing an empty chart", async () => {
    mocked.getQuestionnaireAnalytics.mockResolvedValue({ ...questionnaire, submitted: { availableFrom: null, submissions: 0, customers: 0, firstTime: 0, updates: 0 }, series: [] });
    renderWithPermissions(<QuestionnaireView />, ANALYST);
    expect((await screen.findAllByText("Nothing has been recorded yet")).length).toBe(2);
  });

  it("is available in Arabic", async () => {
    renderWithPermissions(<RoutineAnalyticsView />, ANALYST);
    await screen.findByText("75%");
    act(() => setIntelligenceLanguage("ar"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("تحليلات الروتين");
    expect(screen.getByRole("heading", { level: 1 }).closest("[dir]")!.getAttribute("dir")).toBe("rtl");
  });
});

describe("system health", () => {
  it("names what needs attention, and starts a failed task again only with the permission", async () => {
    mocked.getIntelligenceHealth.mockResolvedValue(health({ attention: ["JOBS_FAILED", "TOTALS_STALE"] }));
    mocked.retryIntelligenceJob.mockResolvedValue({ message: "ok" });
    renderWithPermissions(<HealthView />, can("SKIN_OPERATIONS_MANAGE"));
    const retry = await screen.findAllByRole("button", { name: "Run again" });
    expect(retry.length).toBe(1);
    expect((await screen.findAllByRole("alert")).length).toBeGreaterThan(0);
    fireEvent.click(retry[0]!);
    await waitFor(() => expect(mocked.retryIntelligenceJob.mock.calls[0]![0]).toBe("j1"));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    vi.mocked(refreshRecommendations).mockRejectedValue(new ApiError("Down", 500));
    fireEvent.click(screen.getByRole("button", { name: "Update now" }));
    await waitFor(() => expect(refreshRecommendations).toHaveBeenCalled());
  });

  it("is read-only for someone who may only see settings", async () => {
    renderWithPermissions(<HealthView />, can("SETTINGS_VIEW"));
    await screen.findByRole("table", { name: "Tasks" });
    await screen.findByRole("table", { name: "Latest tasks" });
    expect(screen.queryByRole("button", { name: "Update now" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run again" })).toBeNull();
  });
});

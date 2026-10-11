import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { analysisPage, completedAnalysis, failedAnalysis, recommendationsPage } from "@/test/skin-analysis-fixtures";
import { emptySkinProfile, skinProfile } from "@/test/skin-profile-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { SkinAnalysis } from "@/types/skin-analysis";

const nav = { search: "" };
const router = {
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn((href: string) => {
    nav.search = href.includes("?") ? href.slice(href.indexOf("?")) : "";
  }),
};
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/account/skin-analysis",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const skinProfileService = { getSkinProfile: vi.fn(), getSkinProfileOptions: vi.fn(), createSkinProfile: vi.fn(), updateSkinProfile: vi.fn() };
vi.mock("@/services/skin-profile.service", () => skinProfileService);

const analysisService = { listSkinAnalyses: vi.fn(), getSkinAnalysis: vi.fn(), startSkinAnalysis: vi.fn(), getRecommendations: vi.fn() };
vi.mock("@/services/skin-analysis.service", () => analysisService);

const wishlistService = { getWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() };
vi.mock("@/services/wishlist.service", () => wishlistService);

const { SkinAnalysisView } = await import("@/features/skin-analysis/components/skin-analysis-view");
const { AnalyzingPanel } = await import("@/features/skin-analysis/components/analyzing-panel");

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const view = () => renderWithClient(<SkinAnalysisView minAnalyzingMs={0} />);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Serves the detail of every analysis the list mentions. */
function serve(analyses: SkinAnalysis[]) {
  analysisService.listSkinAnalyses.mockResolvedValue(analysisPage(analyses));
  analysisService.getSkinAnalysis.mockImplementation(async (id: string) => {
    const found = analyses.find((analysis) => analysis.id === id);
    if (!found) throw new ApiError("Skin analysis not found", 404);
    return found;
  });
}

beforeEach(() => {
  nav.search = "";
  router.replace.mockClear();
  Object.values(skinProfileService).forEach((fn) => fn.mockReset());
  Object.values(analysisService).forEach((fn) => fn.mockReset());
  Object.values(wishlistService).forEach((fn) => fn.mockReset());
  skinProfileService.getSkinProfile.mockResolvedValue(skinProfile());
  wishlistService.getWishlist.mockResolvedValue({ items: [] });
  analysisService.getRecommendations.mockResolvedValue(recommendationsPage());
  serve([]);
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("SkinAnalysisView readiness", () => {
  it("never requests anything for a guest", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    view();
    expect(skinProfileService.getSkinProfile).not.toHaveBeenCalled();
    expect(analysisService.listSkinAnalyses).not.toHaveBeenCalled();
  });

  it("shows a loading state, then asks a customer without a profile to build one", async () => {
    skinProfileService.getSkinProfile.mockResolvedValue(emptySkinProfile);
    view();
    expect(screen.getByRole("heading", { level: 1, name: "AI skin analysis" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading your skin analysis" })).toBeTruthy();

    expect(await screen.findByRole("heading", { name: "Build your skin profile first" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Build my skin profile/ }).getAttribute("href")).toBe("/account/skin-profile");
    expect(screen.queryByRole("button", { name: /Start skin analysis/ })).toBeNull();
  });

  it("shows the saved profile it will analyse and offers to start", async () => {
    view();
    expect(await screen.findByRole("heading", { level: 2, name: "Your personal skin assistant" })).toBeTruthy();
    const card = within(screen.getByRole("region", { name: "Your skin profile" }));
    expect(card.getByText("Ready for analysis")).toBeTruthy();
    expect(card.getByText("Combination Skin")).toBeTruthy();
    expect(card.getByText("25–35")).toBeTruthy();
    expect(card.getByText("Acne & Blemishes")).toBeTruthy();
    expect(card.getByText("Deep Hydration")).toBeTruthy();
    expect(card.getByRole("link", { name: "Edit skin profile" }).getAttribute("href")).toBe("/account/skin-profile");
    expect(button(/Start skin analysis/)).toBeTruthy();
  });
});

describe("SkinAnalysisView running an analysis", () => {
  it("shows the analyzing state once, then the real report and recommendations", async () => {
    const pending = deferred<SkinAnalysis>();
    analysisService.startSkinAnalysis.mockReturnValue(pending.promise);
    view();
    fireEvent.click(await screen.findByRole("button", { name: /Start skin analysis/ }));

    expect(await screen.findByRole("heading", { name: "Analyzing your skin profile…" })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Skin analysis progress" }).getAttribute("aria-valuetext")).toMatch(/^Step \d of 3: /);
    expect(screen.getByText("Analyzing your skin profile.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Start skin analysis/ })).toBeNull();
    expect(analysisService.startSkinAnalysis).toHaveBeenCalledTimes(1);

    const created = completedAnalysis();
    serve([created]);
    await act(async () => pending.resolve(created));

    const heading = await screen.findByRole("heading", { level: 2, name: "Your skin appears oily skin with signs of acne & blemishes." });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(router.replace).toHaveBeenCalledWith("/account/skin-analysis?id=an-1", { scroll: false });
    expect(screen.getByText("86% confidence")).toBeTruthy();
    expect(screen.getByText(/Analysed Oct 2, 2026/)).toBeTruthy();
    expect(screen.getByText("Boost hydration")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Detected concerns" })).getByText("Acne & Blemishes")).toBeTruthy();
    expect(screen.getByText("Focus areas: hydration.")).toBeTruthy();
    expect(screen.getAllByText("Focus area")).toHaveLength(1);
    expect(screen.getByText("Your skin analysis is ready.")).toBeTruthy();

    const products = within(await screen.findByRole("list", { name: "Recommended products" }));
    expect(products.getByRole("link", { name: "Oil Control Gel" }).getAttribute("href")).toBe("/products/oil-control-gel");
    expect(products.getByText("92% match")).toBeTruthy();
    expect(products.getByText("Matches your oily skin skin detected by skin analysis")).toBeTruthy();
    expect(analysisService.startSkinAnalysis).toHaveBeenCalledTimes(1);
  });

  it("keeps the customer's place and explains a failed start, then retries", async () => {
    analysisService.startSkinAnalysis.mockRejectedValueOnce(new ApiError("PrismaClientKnownRequestError", 500));
    view();
    fireEvent.click(await screen.findByRole("button", { name: /Start skin analysis/ }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("We couldn't run your skin analysis right now. Please try again.");
    expect(screen.queryByText(/Prisma/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Your personal skin assistant" })).toBeTruthy();

    const created = completedAnalysis();
    analysisService.startSkinAnalysis.mockResolvedValueOnce(created);
    serve([created]);
    fireEvent.click(button(/Start skin analysis/));
    expect(await screen.findByRole("heading", { level: 2, name: /Your skin appears oily skin/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reloads the profile when the backend finds none", async () => {
    analysisService.startSkinAnalysis.mockRejectedValueOnce(new ApiError("Complete your skin profile", 400));
    view();
    fireEvent.click(await screen.findByRole("button", { name: /Start skin analysis/ }));
    skinProfileService.getSkinProfile.mockResolvedValue(emptySkinProfile);

    // Shown in the alert and announced in the live region.
    expect(await screen.findAllByText("Your skin profile is needed before we can analyse your skin.")).toHaveLength(2);
    expect(await screen.findByRole("heading", { name: "Build your skin profile first" })).toBeTruthy();
  });

  it("offers to try again when the analysis could not be completed", async () => {
    serve([failedAnalysis()]);
    view();
    expect(await screen.findByRole("heading", { name: "We couldn't complete this analysis" })).toBeTruthy();

    const created = completedAnalysis({ id: "an-2" });
    analysisService.startSkinAnalysis.mockResolvedValueOnce(created);
    serve([created, failedAnalysis()]);
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("heading", { level: 2, name: /Your skin appears oily skin/ })).toBeTruthy();
    expect(router.replace).toHaveBeenCalledWith("/account/skin-analysis?id=an-2", { scroll: false });
  });
});

describe("SkinAnalysisView saved analyses", () => {
  it("opens the latest analysis with its recommendations", async () => {
    serve([completedAnalysis()]);
    view();
    expect(await screen.findByRole("heading", { level: 2, name: /Your skin appears oily skin/ })).toBeTruthy();
    expect(await screen.findByRole("list", { name: "Recommended products" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your analyses" })).toBeNull();
    expect(button(/Run a new analysis/)).toBeTruthy();
  });

  it("lists previous analyses and shows an older report without the latest recommendations", async () => {
    const latest = completedAnalysis({ id: "an-2", createdAt: "2026-10-02T12:00:00.000Z" });
    const older = completedAnalysis({
      id: "an-1",
      createdAt: "2026-09-30T08:00:00.000Z",
      completedAt: "2026-09-30T08:00:01.000Z",
      result: { ...completedAnalysis().result!, summary: "Your skin appears dry skin." },
    });
    serve([latest, older]);
    nav.search = "?id=an-1";
    view();

    expect(await screen.findByRole("heading", { level: 2, name: "Your skin appears dry skin." })).toBeTruthy();
    const history = within(screen.getByRole("region", { name: "Your analyses" }));
    const links = history.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]!.getAttribute("href")).toBe("/account/skin-analysis?id=an-2");
    expect(links[1]!.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("heading", { name: "Recommended products" })).toBeNull();
    expect(analysisService.getRecommendations).not.toHaveBeenCalled();
  });

  it("points out when the profile changed after the analysis", async () => {
    skinProfileService.getSkinProfile.mockResolvedValue(skinProfile({ updatedAt: "2026-10-03T08:00:00.000Z" }));
    serve([completedAnalysis()]);
    view();
    expect(await screen.findByText("Your skin profile has changed since this analysis")).toBeTruthy();
    expect(screen.getByText("Run a new analysis to include your latest answers.")).toBeTruthy();
  });

  it("shows not found for a missing analysis without retrying", async () => {
    serve([completedAnalysis()]);
    nav.search = "?id=missing";
    view();
    expect(await screen.findByRole("heading", { name: "We couldn't find this analysis" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to my skin analysis" }).getAttribute("href")).toBe("/account/skin-analysis");
    expect(analysisService.getSkinAnalysis).toHaveBeenCalledTimes(1);
  });

  it("offers a retry when the analyses fail to load", async () => {
    analysisService.listSkinAnalyses.mockRejectedValueOnce(new ApiError("down", 500));
    view();
    expect(await screen.findByRole("heading", { name: "Your skin analysis didn't load" })).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("heading", { name: "Your personal skin assistant" })).toBeTruthy();
  });

  it("offers a retry when a report fails to load", async () => {
    serve([completedAnalysis()]);
    analysisService.getSkinAnalysis.mockRejectedValueOnce(new ApiError("down", 500)).mockRejectedValueOnce(new ApiError("down", 500));
    view();
    // The detail query retries a server error once before giving up.
    expect(await screen.findByRole("heading", { name: "This analysis didn't load" }, { timeout: 4000 })).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("heading", { level: 2, name: /Your skin appears oily skin/ })).toBeTruthy();
  });

  it("offers a retry when recommendations fail to load", async () => {
    serve([completedAnalysis()]);
    analysisService.getRecommendations.mockRejectedValueOnce(new ApiError("down", 500));
    view();
    expect(await screen.findByRole("heading", { name: "Your recommendations didn't load" })).toBeTruthy();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("list", { name: "Recommended products" })).toBeTruthy();
  });
});

describe("AnalyzingPanel", () => {
  it("moves through the steps and keeps the last one in progress", () => {
    vi.useFakeTimers();
    try {
      render(<AnalyzingPanel durationMs={300} />);
      const progress = screen.getByRole("progressbar");
      expect(progress.getAttribute("aria-valuenow")).toBe("0");
      act(() => vi.advanceTimersByTime(100));
      expect(progress.getAttribute("aria-valuetext")).toBe("Step 2 of 3: Building your beauty profile");
      act(() => vi.advanceTimersByTime(1000));
      expect(progress.getAttribute("aria-valuenow")).toBe("2");
      expect(screen.getByText("Matching the best products").parentElement?.textContent).toContain("(in progress)");
    } finally {
      vi.useRealTimers();
    }
  });
});

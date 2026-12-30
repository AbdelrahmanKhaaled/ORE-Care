import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { analysisPage, completedAnalysis, failedAnalysis, recommendationsPage } from "@/test/skin-analysis-fixtures";
import { emptySkinProfile, questionnaire, skinProfile } from "@/test/skin-profile-fixtures";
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

const profileService = { getSkinProfile: vi.fn(), getQuestionnaire: vi.fn() };
vi.mock("@/services/skin-profile.service", () => profileService);
const analysisService = { listSkinAnalyses: vi.fn(), getSkinAnalysis: vi.fn(), startSkinAnalysis: vi.fn(), getRecommendations: vi.fn() };
vi.mock("@/services/skin-analysis.service", () => analysisService);
const wishlistService = { getWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() };
vi.mock("@/services/wishlist.service", () => wishlistService);

const { SkinAnalysisView } = await import("@/features/skin-analysis/components/skin-analysis-view");

const button = (name: string | RegExp) => screen.getByRole("button", { name });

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
  window.localStorage.clear();
  router.replace.mockClear();
  [...Object.values(profileService), ...Object.values(analysisService), ...Object.values(wishlistService)].forEach((fn) => fn.mockReset());
  profileService.getSkinProfile.mockResolvedValue(skinProfile());
  profileService.getQuestionnaire.mockResolvedValue(questionnaire);
  wishlistService.getWishlist.mockResolvedValue({ items: [] });
  analysisService.getRecommendations.mockResolvedValue(recommendationsPage());
  serve([]);
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});
afterEach(cleanup);

describe("before the first analysis", () => {
  it("asks for a skin profile first", async () => {
    profileService.getSkinProfile.mockResolvedValue(emptySkinProfile);
    renderWithClient(<SkinAnalysisView />);
    expect((await screen.findByRole("link", { name: "Go to my skin profile" })).getAttribute("href")).toBe("/account/skin-profile");
    expect(screen.queryByRole("button", { name: "Create my skin analysis" })).toBeNull();
  });

  it("says what the analysis is and creates it", async () => {
    renderWithClient(<SkinAnalysisView />);
    expect(await screen.findByText(/don't look at photos, measure your skin or make a diagnosis/)).toBeTruthy();
    const created = completedAnalysis({ id: "an-new" });
    analysisService.startSkinAnalysis.mockImplementation(async () => {
      serve([created]);
      return created;
    });
    fireEvent.click(button("Create my skin analysis"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/account/skin-analysis?id=an-new", { scroll: false }));
    expect(await screen.findByRole("heading", { name: "Based only on your answers" })).toBeTruthy();
  });

  it("explains a refusal and loads the profile again when it is gone", async () => {
    analysisService.startSkinAnalysis.mockRejectedValue(new ApiError("internal text", 400));
    renderWithClient(<SkinAnalysisView />);
    fireEvent.click(await screen.findByRole("button", { name: "Create my skin analysis" }));
    expect(await screen.findByText("Please fill in your skin profile first.")).toBeTruthy();
    expect(screen.queryByText(/internal text/)).toBeNull();
    await waitFor(() => expect(profileService.getSkinProfile).toHaveBeenCalledTimes(2));
  });
});

describe("the report", () => {
  it("shows the customer's answers, unknowns as unknown, and never a score", async () => {
    serve([completedAnalysis()]);
    const { container } = renderWithClient(<SkinAnalysisView />);
    const skin = within(await screen.findByRole("region", { name: "Skin Analysis" }));
    const fact = (label: string) => skin.getByText(label).parentElement!.textContent;
    expect(fact("Skin type")).toBe("Skin typeOily");
    expect(fact("Sensitivity")).toBe("SensitivityNot sure");
    expect(fact("Your concerns")).toBe("Your concernsAcne");
    expect(fact("Your goals")).toBe("Your goalsNot answered");
    expect(fact("Allergies you told us about")).toContain("LanolinAnother ingredient that is not in our list");
    expect(await within(screen.getByRole("region", { name: "Your preferences" })).findByText("A basic one")).toBeTruthy();
    expect(screen.getByText("This is general information, not medical advice.")).toBeTruthy();
    expect(await screen.findByText("Oil Control Gel")).toBeTruthy();
    expect(screen.getByText("Matches oily skin")).toBeTruthy();
    expect(container.textContent).not.toMatch(/\bAI\b|% match|\/100|confidence|hydration/i);
  });

  it("does not guess a skin type and says when the summary is incomplete", async () => {
    serve([completedAnalysis({}, { skinType: { status: "UNKNOWN", value: null }, completion: { status: "INCOMPLETE", missing: ["allergies"] } })]);
    renderWithClient(<SkinAnalysisView />);
    const skin = within(await screen.findByRole("region", { name: "Skin Analysis" }));
    expect(skin.getByText("Skin type").parentElement!.textContent).toBe("Skin typeNot sure");
    expect(screen.getByText(/this summary is not complete/)).toBeTruthy();
  });

  it("offers an update when the answers changed", async () => {
    profileService.getSkinProfile.mockResolvedValue(skinProfile({ submittedAt: "2026-10-05T10:00:00.000Z" }));
    serve([completedAnalysis()]);
    analysisService.startSkinAnalysis.mockResolvedValue(completedAnalysis({ id: "an-2", completedAt: "2026-10-06T10:00:00.000Z" }));
    renderWithClient(<SkinAnalysisView />);
    expect(await screen.findByText("Your answers have changed since this analysis was created.")).toBeTruthy();
    fireEvent.click(button("Update from my latest answers"));
    await waitFor(() => expect(analysisService.startSkinAnalysis).toHaveBeenCalledTimes(1));
  });

  it("explains that suggestions are off", async () => {
    analysisService.getRecommendations.mockResolvedValue({ ...recommendationsPage([]), basedOn: { skinProfile: false, skinAnalysis: false } });
    serve([completedAnalysis()]);
    renderWithClient(<SkinAnalysisView />);
    expect(await screen.findByText(/Suggestions are off/)).toBeTruthy();
  });

  it("shows suggestions only with the latest analysis", async () => {
    nav.search = "?id=an-old";
    serve([completedAnalysis(), completedAnalysis({ id: "an-old", createdAt: "2026-09-01T09:00:00.000Z" })]);
    renderWithClient(<SkinAnalysisView />);
    const history = within(await screen.findByRole("region", { name: "Your analyses" }));
    expect(history.getAllByRole("link")[1]!.getAttribute("aria-current")).toBe("page");
    expect(analysisService.getRecommendations).not.toHaveBeenCalled();
  });

  it("handles unknown and unfinished analyses", async () => {
    nav.search = "?id=missing";
    const first = renderWithClient(<SkinAnalysisView />);
    expect(await screen.findByText("We couldn't find this analysis")).toBeTruthy();
    first.unmount();
    nav.search = "";
    serve([failedAnalysis()]);
    renderWithClient(<SkinAnalysisView />);
    expect(await screen.findByText("This analysis has no result")).toBeTruthy();
  });

  it("is available in Arabic", async () => {
    window.localStorage.setItem("ore-skin-language", "ar");
    serve([completedAnalysis()]);
    renderWithClient(<SkinAnalysisView />);
    const skin = within(await screen.findByRole("region", { name: "تقييم البشرة" }));
    expect(skin.getByText("دهنية")).toBeTruthy();
    expect(skin.getByText("لست متأكدًا")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "منتجات مقترحة لك" })).toBeTruthy();
    expect(screen.queryByText("Matches oily skin")).toBeNull();
  });
});

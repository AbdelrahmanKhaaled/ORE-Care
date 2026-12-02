import { describe, expect, it } from "vitest";

import {
  analysisReadiness,
  confidencePercent,
  metricLabel,
  profileChangedSince,
  skinAnalysisHref,
  startAnalysisProblem,
  toProductListItem,
} from "@/features/skin-analysis/lib/skin-analysis";
import { toSkinProfileSnapshot } from "@/features/skin-profile/lib/skin-profile";
import { completedAnalysis, recommendation } from "@/test/skin-analysis-fixtures";
import { emptySkinProfile, skinProfile } from "@/test/skin-profile-fixtures";
import { ApiError } from "@/types/api-error";

describe("analysisReadiness", () => {
  it("is ready with the saved profile snapshot", () => {
    const snapshot = toSkinProfileSnapshot(skinProfile());
    expect(analysisReadiness(snapshot)).toEqual({ status: "ready", snapshot });
    expect(snapshot?.skinType).toEqual({ code: "COMBINATION", name: "Combination Skin" });
  });

  it("needs a profile when none is saved", () => {
    expect(analysisReadiness(toSkinProfileSnapshot(emptySkinProfile))).toEqual({ status: "missing" });
    expect(analysisReadiness(null)).toEqual({ status: "missing" });
  });
});

describe("startAnalysisProblem", () => {
  it("explains each rejection without exposing the API message", () => {
    expect(startAnalysisProblem(new ApiError("Complete your skin profile before starting a skin analysis", 400))).toEqual({
      message: "Your skin profile is needed before we can analyse your skin.",
      reloadProfile: true,
    });
    expect(startAnalysisProblem(new ApiError("Another skin analysis is being started.", 409)).message).toBe(
      "Another analysis is already starting. Please try again in a moment.",
    );
    expect(startAnalysisProblem(new ApiError("offline", 0)).message).toBe("We couldn't reach ORÈ CARE. Check your connection and try again.");
    const internal = startAnalysisProblem(new ApiError("PrismaClientKnownRequestError: P2002", 500));
    expect(internal).toEqual({ message: "We couldn't run your skin analysis right now. Please try again.", reloadProfile: false });
    expect(startAnalysisProblem(new Error("boom")).message).toBe("We couldn't run your skin analysis right now. Please try again.");
  });
});

describe("skin analysis helpers", () => {
  it("formats confidence, metric names and links", () => {
    expect(confidencePercent(0.856)).toBe(86);
    expect(confidencePercent(1.4)).toBe(100);
    expect(metricLabel("SENSITIVITY")).toBe("Sensitivity");
    expect(skinAnalysisHref()).toBe("/account/skin-analysis");
    expect(skinAnalysisHref("an-1")).toBe("/account/skin-analysis?id=an-1");
  });

  it("notices a profile edited after the analysis", () => {
    const analysis = completedAnalysis();
    expect(profileChangedSince(toSkinProfileSnapshot(skinProfile()), analysis)).toBe(false);
    expect(profileChangedSince(toSkinProfileSnapshot(skinProfile({ updatedAt: "2026-10-03T08:00:00.000Z" })), analysis)).toBe(true);
    expect(profileChangedSince(null, analysis)).toBe(false);
  });

  it("maps a recommendation to the shared product card shape", () => {
    expect(toProductListItem(recommendation.product)).toEqual({
      id: "p-gel",
      name: "Oil Control Gel",
      nameAr: null,
      nameEn: null,
      slug: "oil-control-gel",
      sku: "CRV-GEL-50",
      barcode: null,
      shortDescription: "Light daily gel.",
      price: 320,
      regularPrice: 400,
      salePrice: 320,
      compareAtPrice: 400,
      onSale: true,
      currency: "SAR",
      sizeValue: null,
      sizeUnit: null,
      inStock: true,
      availableQuantity: 12,
      ratingAvg: 4.6,
      ratingCount: 9,
      isFeatured: false,
      brand: { id: "b-1", name: "CeraVe", slug: "cerave" },
      categories: [{ id: "c-1", name: "Moisturizers", nameAr: null, nameEn: null, slug: "moisturizers" }],
      primaryImage: "https://cdn.test/gel.jpg",
    });
  });
});

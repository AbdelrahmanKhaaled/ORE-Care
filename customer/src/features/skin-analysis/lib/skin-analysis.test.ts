import { describe, expect, it } from "vitest";

import { profileChangedSince, skinAnalysisHref, startProblem, toProductListItem } from "@/features/skin-analysis/lib/skin-analysis";
import { completedAnalysis, recommendation } from "@/test/skin-analysis-fixtures";
import { skinProfile } from "@/test/skin-profile-fixtures";
import { ApiError } from "@/types/api-error";

describe("skin analysis helpers", () => {
  it("knows why a new analysis was refused", () => {
    const reasons = [0, 400, 409, 500].map((status) => startProblem(new ApiError("x", status)));
    expect([...reasons, startProblem(new Error("x"))]).toEqual(["offline", "profile", "busy", "failed", "failed"]);
  });

  it("builds report links", () => {
    expect(skinAnalysisHref()).toBe("/account/skin-analysis");
    expect(skinAnalysisHref("an-1")).toBe("/account/skin-analysis?id=an-1");
  });

  it("notices answers changed after the analysis", () => {
    const analysis = completedAnalysis();
    expect(profileChangedSince(skinProfile(), analysis)).toBe(false);
    expect(profileChangedSince(skinProfile({ submittedAt: "2026-10-03T08:00:00.000Z" }), analysis)).toBe(true);
    // Creating an analysis touches the profile, but not the answers.
    expect(profileChangedSince(skinProfile({ updatedAt: "2026-10-03T08:00:00.000Z" }), analysis)).toBe(false);
    expect(profileChangedSince(undefined, analysis)).toBe(false);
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

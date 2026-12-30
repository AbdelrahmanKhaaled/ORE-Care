import { isApiError } from "@/types/api-error";
import type { ProductListItem } from "@/types/catalog";
import type { RecommendedProduct, SkinAnalysis } from "@/types/skin-analysis";
import type { SkinProfile } from "@/types/skin-profile";

export const SKIN_ANALYSIS_PATH = "/account/skin-analysis";

/** Past analyses listed under the report. */
export const SKIN_ANALYSIS_HISTORY_LIMIT = 10;
export const RECOMMENDATION_LIMIT = 8;

export function skinAnalysisHref(id?: string): string {
  return id ? `${SKIN_ANALYSIS_PATH}?id=${encodeURIComponent(id)}` : SKIN_ANALYSIS_PATH;
}

/** True when newer answers were given after the analysis was created. `updatedAt` also moves when an analysis is created. */
export function profileChangedSince(profile: SkinProfile | undefined, analysis: SkinAnalysis): boolean {
  if (!profile?.submittedAt) return false;
  return new Date(profile.submittedAt).getTime() > new Date(analysis.completedAt ?? analysis.createdAt).getTime();
}

export type StartProblem = "offline" | "profile" | "busy" | "failed";

/** Why a new analysis was refused (backend `skin-analysis.service.ts`). */
export function startProblem(error: unknown): StartProblem {
  if (!isApiError(error)) return "failed";
  if (error.status === 0) return "offline";
  if (error.status === 400) return "profile";
  return error.status === 409 ? "busy" : "failed";
}

/** A recommendation in the shape the shared `ProductCard` renders; recommendations carry no featured flag. */
export function toProductListItem(product: RecommendedProduct): ProductListItem {
  return {
    id: product.id,
    name: product.name,
    nameAr: null,
    nameEn: null,
    slug: product.slug,
    sku: product.sku,
    barcode: null,
    shortDescription: product.shortDescription,
    price: product.price,
    regularPrice: product.regularPrice,
    salePrice: product.salePrice,
    compareAtPrice: product.compareAtPrice,
    onSale: product.onSale,
    currency: product.currency,
    sizeValue: null,
    sizeUnit: null,
    inStock: product.inStock,
    availableQuantity: product.availableQuantity,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    isFeatured: false,
    brand: product.brand,
    categories: product.categories.map((category) => ({ ...category, nameAr: null, nameEn: null })),
    primaryImage: product.primaryImage,
  };
}

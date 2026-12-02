import { get, patch } from "./client";
import type {
  PaginatedResult,
  ProductSummary,
  ProductDetail,
  ProductStatus,
  SkinOption,
} from "@/types/admin";

export interface ProductListQuery {
  page?: number;
  limit?: number;
  /** Name (Arabic/English), SKU or barcode. */
  search?: string;
  status?: ProductStatus;
  brandId?: string;
  categoryId?: string;
  includeDeleted?: boolean;
}

/**
 * Products are owned by INBUCO. The backend accepts only these local enrichment
 * fields (strict body); every ERP field is rejected with 422.
 */
export interface ProductEnrichmentInput {
  howToUse?: string | null;
  ingredients?: string | null;
  keyIngredient?: string | null;
  isFeatured?: boolean;
  /** Tag names; replaces the whole set (max 30). */
  tags?: string[];
  skinTypeIds?: string[];
  skinConcernIds?: string[];
  beautyGoalIds?: string[];
}

export async function getProducts(query?: ProductListQuery): Promise<PaginatedResult<ProductSummary>> {
  return get<PaginatedResult<ProductSummary>>("/admin/products", query as Record<string, unknown>);
}

export async function getProductById(id: string): Promise<ProductDetail> {
  return get<ProductDetail>(`/admin/products/${id}`);
}

export async function updateProductEnrichment(id: string, input: ProductEnrichmentInput): Promise<ProductDetail> {
  return patch<ProductDetail>(`/admin/products/${id}`, input);
}

export async function getSkinTypes(): Promise<SkinOption[]> {
  return get<SkinOption[]>("/skin-profile/skin-types");
}

export async function getSkinConcerns(): Promise<SkinOption[]> {
  return get<SkinOption[]>("/skin-profile/concerns");
}

export async function getBeautyGoals(): Promise<SkinOption[]> {
  return get<SkinOption[]>("/skin-profile/goals");
}

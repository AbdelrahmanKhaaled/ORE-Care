import { get, post, patch, del } from "./client";
import type {
  PaginatedResult,
  ProductSummary,
  ProductDetail,
  ProductStatus,
  SizeUnit,
  SkinOption,
} from "@/types/admin";

export interface ProductListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: ProductStatus;
  brandId?: string;
  categoryId?: string;
  includeDeleted?: boolean;
}

export interface ProductVariantInput {
  sku: string;
  sizeValue?: number | null;
  sizeUnit?: SizeUnit | null;
  price: number;
  compareAtPrice?: number | null;
  discountType?: 'PERCENTAGE' | 'FIXED_AMOUNT' | null;
  discountValue?: number | null;
  discountStartDate?: string | null;
  discountEndDate?: string | null;
  isActive?: boolean;
}

export interface ProductVariantUpsertInput extends ProductVariantInput {
  /** Omit to create a new variant; existing variants missing from the list are deactivated. */
  id?: string;
}

export interface ProductImageInput {
  url: string;
  altText?: string | null;
  isPrimary?: boolean;
}

interface ProductFieldsInput {
  name: string;
  slug?: string;
  shortDescription?: string | null;
  description?: string | null;
  howToUse?: string | null;
  ingredients?: string | null;
  keyIngredient?: string | null;
  status?: ProductStatus;
  isFeatured?: boolean;
  categoryIds?: string[];
  skinTypeIds?: string[];
  skinConcernIds?: string[];
  beautyGoalIds?: string[];
  images?: ProductImageInput[];
}

export interface CreateProductInput extends ProductFieldsInput {
  brandId: string;
  variants: ProductVariantInput[];
}

export interface UpdateProductInput extends Partial<ProductFieldsInput> {
  brandId?: string;
  variants?: ProductVariantUpsertInput[];
}

export async function getProducts(query?: ProductListQuery): Promise<PaginatedResult<ProductSummary>> {
  return get<PaginatedResult<ProductSummary>>("/admin/products", query as Record<string, unknown>);
}

export async function getProductById(id: string): Promise<ProductDetail> {
  return get<ProductDetail>(`/admin/products/${id}`);
}

export async function createProduct(input: CreateProductInput): Promise<ProductDetail> {
  return post<ProductDetail>("/admin/products", input);
}

export async function updateProduct(id: string, input: UpdateProductInput): Promise<ProductDetail> {
  return patch<ProductDetail>(`/admin/products/${id}`, input);
}

export async function deleteProduct(id: string): Promise<null> {
  return del<null>(`/admin/products/${id}`);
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

import { get, post, patch, del } from "./client";
import type { PaginatedResult, CategoryItem, BrandItem } from "@/types/admin";

export interface CatalogListQuery {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
}

export interface CategoryListQuery extends CatalogListQuery {
  parentId?: string;
}

export interface CategoryInput {
  name: string;
  slug?: string;
  parentId?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface BrandInput {
  name: string;
  slug?: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  tagline?: string | null;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export async function getCategories(query?: CategoryListQuery): Promise<PaginatedResult<CategoryItem>> {
  return get<PaginatedResult<CategoryItem>>("/admin/categories", query as Record<string, unknown>);
}

export async function getCategoryById(id: string): Promise<CategoryItem> {
  return get<CategoryItem>(`/admin/categories/${id}`);
}

export async function createCategory(input: CategoryInput): Promise<CategoryItem> {
  return post<CategoryItem>("/admin/categories", input);
}

export async function updateCategory(id: string, input: Partial<CategoryInput>): Promise<CategoryItem> {
  return patch<CategoryItem>(`/admin/categories/${id}`, input);
}

export async function deleteCategory(id: string): Promise<null> {
  return del<null>(`/admin/categories/${id}`);
}

export async function getBrands(query?: CatalogListQuery): Promise<PaginatedResult<BrandItem>> {
  return get<PaginatedResult<BrandItem>>("/admin/brands", query as Record<string, unknown>);
}

export async function getBrandById(id: string): Promise<BrandItem> {
  return get<BrandItem>(`/admin/brands/${id}`);
}

export async function createBrand(input: BrandInput): Promise<BrandItem> {
  return post<BrandItem>("/admin/brands", input);
}

export async function updateBrand(id: string, input: Partial<BrandInput>): Promise<BrandItem> {
  return patch<BrandItem>(`/admin/brands/${id}`, input);
}

export async function deleteBrand(id: string): Promise<null> {
  return del<null>(`/admin/brands/${id}`);
}

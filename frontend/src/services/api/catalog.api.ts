import { get } from "./client";
import type { PaginatedResult, CategoryItem, BrandItem, AdminBranch } from "@/types/admin";

/** Categories, brands and branches are synchronised from INBUCO and read-only here. */
export interface CatalogListQuery {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
}

export interface CategoryListQuery extends CatalogListQuery {
  parentId?: string;
}

export async function getCategories(query?: CategoryListQuery): Promise<PaginatedResult<CategoryItem>> {
  return get<PaginatedResult<CategoryItem>>("/admin/categories", query as Record<string, unknown>);
}

export async function getCategoryById(id: string): Promise<CategoryItem> {
  return get<CategoryItem>(`/admin/categories/${id}`);
}

export async function getBrands(query?: CatalogListQuery): Promise<PaginatedResult<BrandItem>> {
  return get<PaginatedResult<BrandItem>>("/admin/brands", query as Record<string, unknown>);
}

export async function getBrandById(id: string): Promise<BrandItem> {
  return get<BrandItem>(`/admin/brands/${id}`);
}

/** Every non-deleted ERP branch (default first, then by name); inactive ones are included. */
export async function getBranches(): Promise<AdminBranch[]> {
  return get<AdminBranch[]>("/admin/branches");
}

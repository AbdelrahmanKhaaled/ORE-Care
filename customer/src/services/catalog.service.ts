import { api, unwrap } from "@/services/api";
import type {
  BrandDetail,
  BrandSummary,
  CategoryDetail,
  CategoryTreeNode,
  Paginated,
  ProductDetail,
  ProductListItem,
  ProductQuery,
} from "@/types/catalog";

/** `GET /catalog/categories`: the ERP category tree (root categories with nested `children`). */
export async function listCategories(): Promise<CategoryTreeNode[]> {
  const response = await api.get("/catalog/categories");
  return unwrap<CategoryTreeNode[]>(response.data);
}

/** `GET /catalog/categories/:slug` */
export async function getCategory(slug: string): Promise<CategoryDetail> {
  const response = await api.get(`/catalog/categories/${encodeURIComponent(slug)}`);
  return unwrap<CategoryDetail>(response.data);
}

/** `GET /catalog/brands` */
export async function listBrands(): Promise<BrandSummary[]> {
  const response = await api.get("/catalog/brands");
  return unwrap<BrandSummary[]>(response.data);
}

/** `GET /catalog/brands/:slug` */
export async function getBrand(slug: string): Promise<BrandDetail> {
  const response = await api.get(`/catalog/brands/${encodeURIComponent(slug)}`);
  return unwrap<BrandDetail>(response.data);
}

/** `GET /catalog/products`; empty values are dropped so the backend applies its defaults. */
export async function listProducts(query: ProductQuery = {}): Promise<Paginated<ProductListItem>> {
  const params = Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined && value !== ""));
  const response = await api.get("/catalog/products", { params });
  return unwrap<Paginated<ProductListItem>>(response.data);
}

/** `GET /catalog/products/:slug` */
export async function getProduct(slug: string): Promise<ProductDetail> {
  const response = await api.get(`/catalog/products/${encodeURIComponent(slug)}`);
  return unwrap<ProductDetail>(response.data);
}

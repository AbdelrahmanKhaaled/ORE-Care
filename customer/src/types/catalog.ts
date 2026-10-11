/** Shapes returned by the public `/catalog/*` endpoints (backend `catalog.types.ts`). */

export interface CategorySummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  productCount?: number;
}

export interface CategoryDetail extends CategorySummary {
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  parent?: CategorySummary | null;
  children?: CategorySummary[];
}

export interface BrandSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  tagline: string | null;
  description: string | null;
  productCount?: number;
}

export interface BrandDetail extends BrandSummary {
  sortOrder: number;
  isActive: boolean;
}

export interface ProductRef {
  id: string;
  name: string;
  slug: string;
}

export interface ProductListItem {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  /** Lowest active variant price. */
  price: number;
  /** Compare-at price of that same variant. */
  compareAtPrice: number | null;
  ratingAvg: number;
  ratingCount: number;
  isFeatured: boolean;
  brand: ProductRef;
  categories: ProductRef[];
  primaryImage: string | null;
  hasMultipleVariants: boolean;
}

export type SizeUnit = "ML" | "G" | "OZ" | "PCS";
export type VariantStockStatus = "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";

export interface ProductVariant {
  id: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  price: number;
  compareAtPrice: number | null;
  isActive: boolean;
  stockStatus: VariantStockStatus;
  /** On-hand stock capped at the per-line cart limit (99). */
  availableQuantity: number;
}

export interface ProductImage {
  id: string;
  url: string;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

export interface ProductTargetLabel {
  id: string;
  code: string;
  name: string;
}

/** `GET /catalog/products/:slug`; only ACTIVE products with their active variants are returned. */
export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  description: string | null;
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  isFeatured: boolean;
  ratingAvg: number;
  ratingCount: number;
  purchaseCount: number;
  brand: ProductRef & { logoUrl: string | null };
  categories: ProductRef[];
  images: ProductImage[];
  variants: ProductVariant[];
  skinTypes: ProductTargetLabel[];
  skinConcerns: ProductTargetLabel[];
  beautyGoals: ProductTargetLabel[];
  createdAt: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<TItem> {
  items: TItem[];
  pagination: PaginationMeta;
}

export const PRODUCT_SORTS = ["newest", "popularity", "price_asc", "price_desc"] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

/** Query accepted by `GET /catalog/products`. */
export interface ProductQuery {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  brand?: string;
  sort?: ProductSort;
}

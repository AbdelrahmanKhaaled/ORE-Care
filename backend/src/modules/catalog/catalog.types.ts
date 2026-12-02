import type { ProductStatus, SizeUnit } from '../../generated/prisma/enums.js';

export interface CategorySummary {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  productCount?: number;
}

export interface CategoryDetail extends CategorySummary {
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  children?: CategorySummary[];
  parent?: CategorySummary | null;
}

/** Node of the ERP category hierarchy (only active categories). */
export interface CategoryTreeNode extends CategorySummary {
  parentId: string | null;
  sortOrder: number;
  children: CategoryTreeNode[];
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

export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface ProductTargetLabel {
  id: string;
  code: string;
  name: string;
}

export interface ProductImageSummary {
  id: string;
  url: string;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

export interface ProductBrandRef {
  id: string;
  name: string;
  slug: string;
}

export interface ProductCategoryRef {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
}

export interface ProductListItem {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  sku: string | null;
  barcode: string | null;
  shortDescription: string | null;
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  inStock: boolean;
  availableQuantity: number;
  ratingAvg: number;
  ratingCount: number;
  isFeatured: boolean;
  brand: ProductBrandRef | null;
  categories: ProductCategoryRef[];
  primaryImage: string | null;
}

export interface ProductDetail {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  sku: string | null;
  barcode: string | null;
  shortDescription: string | null;
  description: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  status: ProductStatus;
  isFeatured: boolean;
  ratingAvg: number;
  ratingCount: number;
  purchaseCount: number;
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  inStock: boolean;
  stockStatus: StockStatus;
  /** Units a customer can add right now: sellable stock capped at the per-line cart limit. */
  availableQuantity: number;
  brand: (ProductBrandRef & { logoUrl: string | null }) | null;
  categories: ProductCategoryRef[];
  images: ProductImageSummary[];
  skinTypes: ProductTargetLabel[];
  skinConcerns: ProductTargetLabel[];
  beautyGoals: ProductTargetLabel[];
  createdAt: Date | string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export type ProductSortOption =
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'popularity';

export interface ProductListFilters {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  brand?: string;
  sort?: ProductSortOption;
}

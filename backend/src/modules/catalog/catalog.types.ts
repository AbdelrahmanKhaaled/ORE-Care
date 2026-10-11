import type { ProductStatus, SizeUnit } from '../../generated/prisma/enums.js';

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
  children?: CategorySummary[];
  parent?: CategorySummary | null;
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

export interface ProductVariantSummary {
  id: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  price: number;
  compareAtPrice: number | null;
  isActive: boolean;
}

export type VariantStockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface ProductDetailVariant extends ProductVariantSummary {
  stockStatus: VariantStockStatus;
  /** Units a customer can add right now: on-hand stock capped at the per-line cart limit. */
  availableQuantity: number;
}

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

export interface ProductListItem {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  price: number;
  compareAtPrice: number | null;
  ratingAvg: number;
  ratingCount: number;
  isFeatured: boolean;
  brand: {
    id: string;
    name: string;
    slug: string;
  };
  categories: Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  primaryImage: string | null;
  hasMultipleVariants: boolean;
}

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  description: string | null;
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  status: ProductStatus;
  isFeatured: boolean;
  ratingAvg: number;
  ratingCount: number;
  purchaseCount: number;
  brand: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  };
  categories: Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  images: ProductImageSummary[];
  variants: ProductDetailVariant[];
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

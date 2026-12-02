/**
 * Shapes returned by the public `/catalog/*` endpoints (backend `catalog.types.ts`).
 * INBUCO ERP is the source of truth: products carry their own SKU, price and stock; there are no variants.
 */

export interface CategorySummary {
  id: string;
  /** Display name (English when INBUCO sent one). */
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
  parent?: CategorySummary | null;
  children?: CategorySummary[];
}

/** Node of the ERP category hierarchy returned by `GET /catalog/categories` (active categories only). */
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

export interface ProductRef {
  id: string;
  name: string;
  slug: string;
}

export interface ProductCategoryRef extends ProductRef {
  nameAr: string | null;
  nameEn: string | null;
}

export type SizeUnit = "ML" | "G" | "OZ" | "PCS";
export type StockStatus = "IN_STOCK" | "LOW_STOCK" | "OUT_OF_STOCK";

/**
 * ERP pricing of one product (backend `resolveProductPricing`): `price` (what is charged) is
 * `salePrice ?? regularPrice`; `compareAtPrice` is the struck-through price when there is one.
 */
export interface ProductPricing {
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
}

/** Sellable ERP stock minus local reservations; `availableQuantity` is capped at the per-line limit (99). */
export interface ProductAvailability {
  inStock: boolean;
  availableQuantity: number;
}

export interface ProductListItem extends ProductPricing, ProductAvailability {
  id: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  sku: string | null;
  barcode: string | null;
  shortDescription: string | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  ratingAvg: number;
  ratingCount: number;
  isFeatured: boolean;
  /** Null when INBUCO sent no brand. */
  brand: ProductRef | null;
  categories: ProductCategoryRef[];
  primaryImage: string | null;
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

/** `GET /catalog/products/:slug`; only ACTIVE products are returned. */
export interface ProductDetail extends ProductPricing, ProductAvailability {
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
  isFeatured: boolean;
  ratingAvg: number;
  ratingCount: number;
  purchaseCount: number;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  stockStatus: StockStatus;
  /** Null when INBUCO sent no brand. */
  brand: (ProductRef & { logoUrl: string | null }) | null;
  categories: ProductCategoryRef[];
  images: ProductImage[];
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

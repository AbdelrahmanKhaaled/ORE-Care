import type {
  OrderStatus,
  ProductStatus,
  ReviewStatus,
  SizeUnit,
  UserRole,
  UserStatus,
} from '../../generated/prisma/enums.js';
import type { PaginatedOrdersResponse } from '../orders/orders.types.js';

// -----------------------------------------------------------------------------
// Shared
// -----------------------------------------------------------------------------

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface AdminActor {
  id: string;
  role: UserRole;
}

// -----------------------------------------------------------------------------
// Dashboard
// -----------------------------------------------------------------------------

export interface LowStockVariant {
  variantId: string;
  sku: string;
  productId: string;
  productName: string;
  quantityOnHand: number;
  lowStockThreshold: number;
}

export interface DashboardResponse {
  totals: {
    users: number;
    orders: number;
    revenue: number;
    pendingOrders: number;
    deliveredOrders: number;
    lowStockVariants: number;
  };
  currency: string;
  lowStock: LowStockVariant[];
  recentOrders: PaginatedOrdersResponse['items'];
}

// -----------------------------------------------------------------------------
// Products
// -----------------------------------------------------------------------------

export interface AdminLabel {
  id: string;
  name: string;
}

export interface AdminProductSummary {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  isFeatured: boolean;
  brand: AdminLabel;
  primaryImage: string | null;
  variantCount: number;
  skus: string[];
  categories: AdminLabel[];
  minPrice: number | null;
  maxPrice: number | null;
  totalStock: number;
  ratingAvg: number;
  ratingCount: number;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface AdminVariantResponse {
  id: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  price: number;
  compareAtPrice: number | null;
  isActive: boolean;
  quantityOnHand: number;
}

export interface AdminProductDetail extends AdminProductSummary {
  shortDescription: string | null;
  description: string | null;
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  categories: Array<{ id: string; name: string; slug: string }>;
  skinTypes: Array<{ id: string; code: string; name: string }>;
  skinConcerns: Array<{ id: string; code: string; name: string }>;
  beautyGoals: Array<{ id: string; code: string; name: string }>;
  variants: AdminVariantResponse[];
  images: Array<{ id: string; url: string; altText: string | null; sortOrder: number; isPrimary: boolean }>;
}

// -----------------------------------------------------------------------------
// Categories / Brands
// -----------------------------------------------------------------------------

export interface AdminCategoryResponse {
  id: string;
  parentId: string | null;
  parent: AdminLabel | null;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  childCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminBrandResponse {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  tagline: string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  createdAt: Date;
  updatedAt: Date;
}

// -----------------------------------------------------------------------------
// Orders
// -----------------------------------------------------------------------------

export interface AdminOrdersResponse extends PaginatedOrdersResponse {
  statusCounts: Partial<Record<OrderStatus, number>>;
}

// -----------------------------------------------------------------------------
// Users
// -----------------------------------------------------------------------------

export interface AdminUserSummary {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  orderCount: number;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface AdminUserDetail extends AdminUserSummary {
  phoneVerifiedAt: Date | null;
  profile: {
    avatarUrl: string | null;
    gender: string | null;
    dateOfBirth: Date | null;
  } | null;
  addressCount: number;
  hasSkinProfile: boolean;
  orderStats: {
    completedOrders: number;
    totalSpent: number;
  };
}

// -----------------------------------------------------------------------------
// Inventory
// -----------------------------------------------------------------------------

export interface AdminInventoryItem {
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  price: number;
  isActive: boolean;
  product: { id: string; name: string; status: ProductStatus };
  quantityOnHand: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  updatedAt: Date | null;
}

// -----------------------------------------------------------------------------
// Reviews
// -----------------------------------------------------------------------------

export interface AdminReviewResponse {
  id: string;
  rating: number;
  comment: string | null;
  status: ReviewStatus;
  isVerifiedPurchase: boolean;
  product: { id: string; name: string; slug: string };
  reviewer: { id: string; fullName: string };
  createdAt: Date;
  updatedAt: Date;
}

// -----------------------------------------------------------------------------
// Analytics
// -----------------------------------------------------------------------------

export interface AnalyticsResponse {
  range: { from: Date | null; to: Date | null };
  salesSummary: {
    completedOrders: number;
    revenue: number;
    averageOrderValue: number;
    itemsSold: number;
    ordersByStatus: Partial<Record<OrderStatus, number>>;
  };
  topProducts: Array<{ productId: string; name: string; quantitySold: number; revenue: number }>;
  topCategories: Array<{ categoryId: string; name: string; quantitySold: number; revenue: number }>;
  customerStatistics: {
    totalCustomers: number;
    activeCustomers: number;
    suspendedCustomers: number;
    newCustomers: number;
    customersWithOrders: number;
    repeatCustomers: number;
  };
  skinStatistics: {
    profiles: number;
    concerns: Array<{ id: string; code: string; name: string; count: number }>;
    skinTypes: Array<{ id: string; code: string; name: string; count: number }>;
  };
}
import type { AssessmentResult } from '../skin-analysis/skin-assessment.js';
import type {
  AgeRange,
  OrderStatus,
  ProductStatus,
  ReviewStatus,
  SizeUnit,
  UserRole,
  UserStatus,
} from '../../generated/prisma/enums.js';
import type { CartItemUnavailableReason } from '../cart/cart.types.js';
import type { CartCouponResponse } from '../coupons/coupons.types.js';
import type { InventoryMovementResponse } from '../inventory/inventory.types.js';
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

export interface LowStockProduct {
  productId: string;
  productName: string;
  sku: string | null;
  erpAvailable: number;
  reservedQuantity: number;
  sellable: number;
  lowStockThreshold: number;
}

export interface DashboardResponse {
  totals: {
    users: number;
    orders: number;
    revenue: number;
    pendingOrders: number;
    deliveredOrders: number;
    lowStockProducts: number;
  };
  currency: string;
  lowStock: LowStockProduct[];
  recentOrders: PaginatedOrdersResponse['items'];
}

// -----------------------------------------------------------------------------
// Products
// -----------------------------------------------------------------------------

export interface AdminLabel {
  id: string;
  name: string;
}

export interface AdminProductAvailability {
  erpAvailable: number;
  reservedQuantity: number;
  /** max(0, erpAvailable - reservedQuantity). */
  sellable: number;
  lowStockThreshold: number;
  stockStatus: AdminStockStatus;
}

export interface AdminBranchStock {
  branchId: string;
  name: string;
  erpAvailable: number;
}

export interface AdminProductSummary {
  id: string;
  erpExternalId: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  sku: string | null;
  barcode: string | null;
  /** ERP owned: ACTIVE = active in INBUCO, ARCHIVED = inactive/deleted in INBUCO. */
  status: ProductStatus;
  isFeatured: boolean;
  brand: AdminLabel | null;
  primaryImage: string | null;
  categories: AdminLabel[];
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  availability: AdminProductAvailability;
  erpUpdatedAt: Date | null;
  erpSyncedAt: Date | null;
  ratingAvg: number;
  ratingCount: number;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface AdminProductDetail extends AdminProductSummary {
  shortDescription: string | null;
  description: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  /** Raw INBUCO price exactly as received. */
  erpPrice: number | null;
  pricesIncludeVat: boolean;
  vatRate: number | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  /** Local enrichment (editable). */
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  tags: Array<{ id: string; name: string; slug: string }>;
  categories: Array<{ id: string; name: string; slug: string }>;
  skinTypes: Array<{ id: string; code: string; name: string }>;
  skinConcerns: Array<{ id: string; code: string; name: string }>;
  beautyGoals: Array<{ id: string; code: string; name: string }>;
  images: Array<{ id: string; url: string; altText: string | null; sortOrder: number; isPrimary: boolean }>;
  branches: AdminBranchStock[];
}

// -----------------------------------------------------------------------------
// Categories / Brands
// -----------------------------------------------------------------------------

export interface AdminCategoryResponse {
  id: string;
  erpExternalId: string | null;
  erpCode: string | null;
  parentId: string | null;
  parent: AdminLabel | null;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  childCount: number;
  erpUpdatedAt: Date | null;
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
// Branches (ERP owned, read-only)
// -----------------------------------------------------------------------------

export interface AdminBranchResponse {
  id: string;
  erpExternalId: string;
  code: string | null;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  isDefault: boolean;
  address: string | null;
  district: string | null;
  city: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  isActive: boolean;
  erpSyncedAt: Date | null;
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
  /** Always null: skin answers need their own permission, see `GET /admin/users/:id/skin-profile`. Kept for older clients. */
  skinProfile: null;
  orderStats: {
    completedOrders: number;
    totalSpent: number;
  };
  reviewStats: {
    productReviews: number;
    hiddenProductReviews: number;
    averageProductRating: number | null;
    orderReviews: number;
    averageOrderRating: number | null;
  };
}

/** `GET /admin/users/:id/skin-profile`. Budget, schedule and owned products are left out: support does not need them. */
export interface AdminUserSkinProfile {
  age: { range: AgeRange | null; source: 'DATE_OF_BIRTH' | 'ANSWER' | null };
  profile: AssessmentResult['assessment'];
  submittedAt: Date;
  updatedAt: Date;
}

// -----------------------------------------------------------------------------
// Inventory
// -----------------------------------------------------------------------------

export type AdminStockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface AdminInventoryItem {
  productId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  erpAvailable: number;
  reservedQuantity: number;
  /** max(0, erpAvailable - reservedQuantity). */
  sellable: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  stockStatus: AdminStockStatus;
  status: ProductStatus;
  branches: AdminBranchStock[];
  erpSyncedAt: Date | null;
}

export interface AdminStockMovement extends InventoryMovementResponse {
  performer: { id: string; fullName: string } | null;
}

export interface AdminProductMovementsResponse extends Paginated<AdminStockMovement> {
  product: AdminInventoryItem;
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
  product: { id: string; name: string; slug: string; imageUrl: string | null };
  reviewer: { id: string; fullName: string };
  createdAt: Date;
  updatedAt: Date;
}

// -----------------------------------------------------------------------------
// Abandoned carts
// -----------------------------------------------------------------------------

export interface AbandonedCartCustomer {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
}

export interface AbandonedCartSummary {
  cartId: string;
  customer: AbandonedCartCustomer;
  /** Distinct cart lines. */
  itemCount: number;
  /** Sum of line quantities. */
  totalUnits: number;
  /** Lines at today's prices after product discounts, as the customer's cart shows them. */
  currentSubtotal: number;
  /** Lines that cannot be checked out as they are (product off sale or not enough stock). */
  unavailableItemCount: number;
  currency: string;
  /** Last product addition (UTC). */
  lastActivityAt: Date;
  /** `lastActivityAt` + 1 hour. */
  abandonedSince: Date;
}

export interface AbandonedCartItem {
  productId: string;
  productName: string;
  brand: { id: string; name: string } | null;
  sku: string | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  image: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  lineSubtotal: number;
  /** Sellable stock capped at the per-line limit. */
  availableQuantity: number;
  isAvailable: boolean;
  unavailableReason: CartItemUnavailableReason | null;
}

export interface AbandonedCartDetail {
  cartId: string;
  customer: AbandonedCartCustomer;
  lastActivityAt: Date;
  abandonedSince: Date;
  currency: string;
  items: AbandonedCartItem[];
  totals: {
    itemCount: number;
    totalUnits: number;
    currentSubtotal: number;
    /** Product discount of the attached coupon if it still applies; 0 otherwise. */
    couponDiscount: number;
    /** Subtotal minus the coupon discount; delivery and loyalty points are priced at checkout. */
    total: number;
    unavailableItemCount: number;
  };
  /** The attached coupon evaluated against this cart now, as the customer sees it; null when none. */
  coupon: CartCouponResponse | null;
}

// -----------------------------------------------------------------------------
// Analytics
// -----------------------------------------------------------------------------

export type TrendGranularity = 'day' | 'week' | 'month';

export interface AnalyticsResponse {
  range: { from: Date | null; to: Date | null };
  salesSummary: {
    totalOrders: number;
    completedOrders: number;
    revenue: number;
    averageOrderValue: number;
    itemsSold: number;
    ordersByStatus: Partial<Record<OrderStatus, number>>;
  };
  /** `period` is the UTC start date (YYYY-MM-DD) of each day, week (Monday) or month. */
  salesTrend: {
    granularity: TrendGranularity;
    points: Array<{ period: string; orders: number; completedOrders: number; revenue: number; newCustomers: number }>;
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
    beautyGoals: Array<{ id: string; code: string; name: string; count: number }>;
  };
  /** Delivery orders (not cancelled) by the city and area of their address; `revenue` counts completed orders. */
  locationStatistics: {
    totalOrders: number;
    cityCount: number;
    areaCount: number;
    cities: Array<LocationStat & { areas: LocationStat[] }>;
  };
}

export interface LocationStat {
  name: string;
  orders: number;
  completedOrders: number;
  revenue: number;
}
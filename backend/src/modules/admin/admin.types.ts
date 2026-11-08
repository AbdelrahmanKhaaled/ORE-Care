import type {
  AgeRange,
  AiSessionStatus,
  DiscountType,
  OrderStatus,
  ProductPreference,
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
  discountType: DiscountType | null;
  discountValue: number | null;
  discountStartDate: string | null;
  discountEndDate: string | null;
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
  skinProfile: AdminUserSkinProfile | null;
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

export interface AdminUserSkinProfile {
  skinType: string;
  ageRange: AgeRange;
  productPreference: ProductPreference;
  concerns: string[];
  goals: string[];
  submittedAt: Date;
  updatedAt: Date;
  latestAnalysis: { status: AiSessionStatus; headlineGoal: string | null; completedAt: Date | null } | null;
}

// -----------------------------------------------------------------------------
// Inventory
// -----------------------------------------------------------------------------

export type AdminStockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface AdminInventoryItem {
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  price: number;
  isActive: boolean;
  product: { id: string; name: string; status: ProductStatus; imageUrl: string | null };
  quantityOnHand: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  stockStatus: AdminStockStatus;
  updatedAt: Date | null;
}

export interface AdminStockMovement extends InventoryMovementResponse {
  performer: { id: string; fullName: string } | null;
}

export interface AdminVariantMovementsResponse extends Paginated<AdminStockMovement> {
  variant: AdminInventoryItem;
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
  /** Lines that cannot be checked out as they are (product/variant off sale or not enough stock). */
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
  brand: { id: string; name: string };
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  image: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  lineSubtotal: number;
  /** On-hand stock capped at the per-line limit. */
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
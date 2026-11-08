/**
 * Admin domain data types matching ORÈ CARE backend responses.
 */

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

// -----------------------------------------------------------------------------
// Dashboard
// -----------------------------------------------------------------------------

export interface LowStockItem {
  variantId: string;
  sku: string;
  productId: string;
  productName: string;
  quantityOnHand: number;
  lowStockThreshold: number;
}

export interface DashboardStats {
  totals: {
    users: number;
    orders: number;
    revenue: number;
    pendingOrders: number;
    deliveredOrders: number;
    lowStockVariants: number;
  };
  currency: string;
  lowStock: LowStockItem[];
  recentOrders: OrderSummary[];
}

// -----------------------------------------------------------------------------
// Analytics
// -----------------------------------------------------------------------------

export type AnalyticsGranularity = "day" | "week" | "month";

export interface AnalyticsTrendPoint {
  /** UTC start date (YYYY-MM-DD) of the day, week (Monday) or month. */
  period: string;
  orders: number;
  completedOrders: number;
  revenue: number;
  newCustomers: number;
}

export interface AnalyticsData {
  range: { from: string | null; to: string | null };
  salesSummary: {
    totalOrders: number;
    completedOrders: number;
    revenue: number;
    averageOrderValue: number;
    itemsSold: number;
    ordersByStatus: Record<string, number>;
  };
  salesTrend: {
    granularity: AnalyticsGranularity;
    points: AnalyticsTrendPoint[];
  };
  topProducts: Array<{
    productId: string;
    name: string;
    quantitySold: number;
    revenue: number;
  }>;
  topCategories: Array<{
    categoryId: string;
    name: string;
    quantitySold: number;
    revenue: number;
  }>;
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
  /** Delivery orders (not cancelled) by address city and area; revenue counts completed orders only. */
  locationStatistics: {
    totalOrders: number;
    cityCount: number;
    areaCount: number;
    cities: Array<AnalyticsLocation & { areas: AnalyticsLocation[] }>;
  };
}

export interface AnalyticsLocation {
  name: string;
  orders: number;
  completedOrders: number;
  revenue: number;
}

// -----------------------------------------------------------------------------
// Banners
// -----------------------------------------------------------------------------

/** Icon keys the storefront can draw beside a highlight (backend `BANNER_HIGHLIGHT_ICONS`). */
export type BannerHighlightIcon =
  | "sparkles"
  | "scan-face"
  | "leaf"
  | "heart"
  | "truck"
  | "shield-check"
  | "star"
  | "gift"
  | "droplets"
  | "sun"
  | "gem"
  | "badge-percent"
  | "flask"
  | "clock";

export interface BannerHighlight {
  title: string;
  text: string | null;
  icon: BannerHighlightIcon | null;
}

/** LIVE: on the home page now. SCHEDULED: starts later. EXPIRED: its end has passed. */
export type BannerStatus = "LIVE" | "SCHEDULED" | "EXPIRED" | "INACTIVE";

export interface BannerItem {
  id: string;
  subheading: string | null;
  heading: string | null;
  description: string | null;
  imageUrl: string | null;
  highlights: BannerHighlight[];
  ctaLabel: string | null;
  ctaUrl: string | null;
  secondaryCtaLabel: string | null;
  secondaryCtaUrl: string | null;
  placement: string;
  sortOrder: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  status: BannerStatus;
  createdAt: string;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Admin permissions
// -----------------------------------------------------------------------------

export interface PermissionSummary {
  code: string;
  name: string;
  description: string | null;
}

export interface PermissionModuleGroup {
  module: string;
  code: string;
  description: string | null;
  permissions: PermissionSummary[];
}

export interface AdminPermissionView {
  userId: string;
  role: UserRole;
  /** SUPER_ADMIN always has every permission and has no editable set. */
  fullAccess: boolean;
  /** Token of the assigned set; sent back as `expectedVersion` when saving. */
  version: string;
  permissions: Array<PermissionSummary & { module: string }>;
}

export interface MyPermissions {
  userId: string;
  role: UserRole;
  fullAccess: boolean;
  version: string;
  /** Backend permission codes, e.g. PRODUCTS_VIEW. Empty for SUPER_ADMIN. */
  permissions: string[];
}

// -----------------------------------------------------------------------------
// Orders
// -----------------------------------------------------------------------------

export type OrderStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'PICKED_UP'
  | 'CANCELLED';

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' | 'CANCELLED';

export type PaymentMethod = 'CASH_ON_DELIVERY';

export interface OrderSummary {
  fulfillmentType?: "DELIVERY" | "PICKUP";
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totalAmount: number;
  currency: string;
  itemCount: number;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentStatus | null;
  placedAt: string;
}

export interface OrderItem {
  id: string;
  productId: string | null;
  variantId: string | null;
  productName: string;
  brandName: string;
  sku: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderDetail
  extends Omit<OrderSummary, 'itemCount' | 'customerName' | 'customerPhone' | 'paymentMethod' | 'paymentStatus'> {
  pickup?: { branchId: string; branchName: string; branchAddress: string; pickupCode: string; estimatedReadyAt: string | null; readyAt: string | null; pickedUpAt: string | null } | null;
  erpStatus?: { status: string; attempts: number; lastError: string | null } | null;
  shipment?: { id: string; provider: string; externalId: string | null; barcode: string | null; invoice: string | null; providerStatus: string | null; operationStatus: string; cost: number | null; cod: number | null; trackingUrl: string | null; quote?: ShipmentQuote | null } | null;
  returnRequest?: { id: string; status: string; reason: string; reviewNote: string | null; createdAt: string } | null;
  canRequestReturn?: boolean;

  fulfillmentType: 'DELIVERY' | 'PICKUP';
  subtotalAmount: number;
  /** Coupon discount on the products. */
  discountAmount: number;
  deliveryFee: number;
  /** The coupon as charged at checkout; unaffected by later coupon edits. */
  coupon: { code: string; discountAmount: number } | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: number;
  /** Points credited when the order was delivered; 0 before delivery or after a reversal. */
  loyaltyPointsEarned: number;
  customer: {
    name: string;
    phone: string;
    email: string | null;
  };
  notes: string | null;
  deliveryAddress: {
    recipientName: string;
    recipientPhone: string;
    cityName: string;
    areaName: string;
    street: string;
    building: string;
    floor: string | null;
    apartment: string | null;
    landmark: string | null;
  } | null;
  payment: {
    method: PaymentMethod;
    status: PaymentStatus;
    amount: number;
    paidAt: string | null;
  } | null;
  items: OrderItem[];
  statusHistory: Array<{
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    note: string | null;
    createdAt: string;
  }>;
  placedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface AdminOrdersResponse extends PaginatedResult<OrderSummary> {
  statusCounts: Partial<Record<OrderStatus, number>>;
}

// -----------------------------------------------------------------------------
// Products
// -----------------------------------------------------------------------------

export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type SizeUnit = 'ML' | 'G' | 'OZ' | 'PCS';

export interface ProductVariant {
  id: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  price: number;
  compareAtPrice: number | null;
  discountType?: 'PERCENTAGE' | 'FIXED_AMOUNT' | null;
  discountValue?: number | null;
  discountStartDate?: string | null;
  discountEndDate?: string | null;
  isActive: boolean;
  quantityOnHand: number;
}

export interface ProductSummary {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  isFeatured: boolean;
  brand: { id: string; name: string };
  primaryImage: string | null;
  variantCount: number;
  skus: string[];
  categories: Array<{ id: string; name: string }>;
  minPrice: number | null;
  maxPrice: number | null;
  totalStock: number;
  ratingAvg: number;
  ratingCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ProductImage {
  id: string;
  url: string;
  altText: string | null;
  sortOrder: number;
  isPrimary: boolean;
}

export interface SkinOption {
  id: string;
  code: string;
  name: string;
}

export interface ProductDetail extends ProductSummary {
  shortDescription: string | null;
  description: string | null;
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  categories: Array<{ id: string; name: string; slug: string }>;
  skinTypes: SkinOption[];
  skinConcerns: SkinOption[];
  beautyGoals: SkinOption[];
  variants: ProductVariant[];
  images: ProductImage[];
}

// -----------------------------------------------------------------------------
// Categories & Brands
// -----------------------------------------------------------------------------

export interface CategoryItem {
  id: string;
  parentId: string | null;
  parent: { id: string; name: string } | null;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
  childCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BrandItem {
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
  createdAt: string;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Inventory
// -----------------------------------------------------------------------------

export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface InventoryItem {
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: string | null;
  price: number;
  isActive: boolean;
  product: { id: string; name: string; status: ProductStatus; imageUrl: string | null };
  quantityOnHand: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  stockStatus: StockStatus;
  updatedAt: string | null;
}

export type StockMovementType = 'RESTOCK' | 'SALE' | 'ORDER_CANCELLED' | 'ADJUSTMENT' | 'RETURN';
export type ManualStockMovementType = 'RESTOCK' | 'ADJUSTMENT' | 'RETURN';

export interface StockMovement {
  id: string;
  variantId: string;
  type: StockMovementType;
  quantityDelta: number;
  quantityAfter: number;
  orderId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: string;
}

export interface AdminStockMovement extends StockMovement {
  performer: { id: string; fullName: string } | null;
}

export interface VariantMovementsResponse extends PaginatedResult<AdminStockMovement> {
  variant: InventoryItem;
}

export interface StockAdjustmentResult {
  inventory: {
    variantId: string;
    quantityOnHand: number;
    lowStockThreshold: number;
    inStock: boolean;
  };
  movement: StockMovement;
}

// -----------------------------------------------------------------------------
// Users
// -----------------------------------------------------------------------------

export type UserRole = 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface UserSummary {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: UserRole;
  status: UserStatus;
  orderCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface UserDetail extends UserSummary {
  phoneVerifiedAt: string | null;
  profile: {
    avatarUrl: string | null;
    gender: string | null;
    dateOfBirth: string | null;
  } | null;
  addressCount: number;
  hasSkinProfile: boolean;
  skinProfile: UserSkinProfile | null;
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

export type AiSessionStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface UserSkinProfile {
  skinType: string;
  ageRange: 'AGE_18_25' | 'AGE_25_35' | 'AGE_35_PLUS';
  productPreference: 'NATURAL' | 'PREMIUM' | 'SIMPLE_ROUTINE';
  concerns: string[];
  goals: string[];
  submittedAt: string;
  updatedAt: string;
  latestAnalysis: { status: AiSessionStatus; headlineGoal: string | null; completedAt: string | null } | null;
}

// -----------------------------------------------------------------------------
// Reviews
// -----------------------------------------------------------------------------

export type ReviewStatus = 'PUBLISHED' | 'HIDDEN';

export interface ReviewItem {
  id: string;
  rating: number;
  comment: string | null;
  status: ReviewStatus;
  isVerifiedPurchase: boolean;
  product: { id: string; name: string; slug: string; imageUrl: string | null };
  reviewer: { id: string; fullName: string };
  createdAt: string;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Audit logs
// -----------------------------------------------------------------------------

export type AuditJson = string | number | boolean | null | AuditJson[] | { [key: string]: AuditJson };

export interface AuditActor {
  id: string;
  fullName: string;
  email: string | null;
  role: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  /** Null when the acting account was deleted. */
  actor: AuditActor | null;
  oldValue: AuditJson;
  newValue: AuditJson;
  /** Legacy payload (admin sign-in). */
  changes: AuditJson;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// Loyalty points
// -----------------------------------------------------------------------------

export type LoyaltyTransactionType = 'EARN' | 'REDEEM' | 'REVERSAL';

export interface LoyaltyCustomerRef {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
}

export interface LoyaltyTransactionItem {
  id: string;
  type: LoyaltyTransactionType;
  /** Signed: positive credits the balance, negative debits it. */
  pointsDelta: number;
  balanceAfter: number;
  /** EARN: eligible amount; REDEEM: discount granted; REVERSAL: amount of the reversed entry. */
  monetaryAmount: number | null;
  description: string;
  order: { id: string; orderNumber: string } | null;
  /** For a REVERSAL, the type of the entry it cancelled. */
  reversedType: LoyaltyTransactionType | null;
  customer: LoyaltyCustomerRef;
  createdAt: string;
}

export interface LoyaltyCustomerSummary {
  customer: LoyaltyCustomerRef;
  balance: number;
  balanceValue: number;
}

export interface LoyaltyCustomerDetail extends LoyaltyCustomerSummary {
  currency: string;
  totals: { earned: number; redeemed: number; reversed: number };
}

export interface LoyaltyCustomersResponse extends PaginatedResult<LoyaltyCustomerSummary> {
  currency: string;
}

export interface LoyaltyTransactionsResponse extends PaginatedResult<LoyaltyTransactionItem> {
  currency: string;
}

// -----------------------------------------------------------------------------
// Coupons
// -----------------------------------------------------------------------------

export type CouponDiscountType = 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_DELIVERY';

/** Derived by the backend from the active flag, the dates and the usage. */
export type CouponStatus = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'EXHAUSTED' | 'INACTIVE';

export interface CouponItem {
  id: string;
  code: string;
  description: string | null;
  discountType: CouponDiscountType;
  /** Percent for PERCENTAGE, amount for FIXED_AMOUNT, 0 for FREE_DELIVERY. */
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number | null;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  timesUsed: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  status: CouponStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CouponDetail extends CouponItem {
  usage: {
    /** Redemptions on orders that were not cancelled (what the limits count). */
    redemptions: number;
    cancelledRedemptions: number;
    uniqueCustomers: number;
    totalDiscount: number;
    remainingUses: number | null;
  };
}

export interface CouponRedemptionItem {
  id: string;
  couponId: string;
  /** The code as charged on the order. */
  couponCode: string;
  discountAmount: number;
  createdAt: string;
  customer: { id: string; fullName: string; phone: string };
  order: { id: string; orderNumber: string; status: OrderStatus; totalAmount: number };
}

export interface CouponPayload {
  code?: string;
  description?: string | null;
  discountType?: CouponDiscountType;
  discountValue?: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number | null;
  usageLimitTotal?: number | null;
  usageLimitPerUser?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  isActive?: boolean;
}

/** Normalized Logestechs reference item (provider IDs, not ORE Care address IDs). */
export interface ShippingOption {
  id: number;
  name: string;
  arabicName: string | null;
  regionId?: number | null;
  cityId?: number | null;
}

export interface ShipmentQuoteRequest {
  originBranchId?: string;
  originRegionId: number;
  destinationRegionId: number;
  destinationCityId: number;
  destinationVillageId: number;
  parcelTypeId?: number;
  serviceTypeId?: number;
  vehicleTypeId?: number;
  weight?: number;
  length?: number;
  width?: number;
  depth?: number;
}

type QuoteLabel = { id: number; name: string; arabicName: string | null };

export interface ShipmentQuoteConfiguration {
  request: Omit<ShipmentQuoteRequest, "originBranchId" | "destinationCityId">;
  origin: { region: QuoteLabel; branch: { id: string; name: string; addressLine: string } | null };
  destination: { region: QuoteLabel; city: QuoteLabel; village: QuoteLabel };
  parcelType: QuoteLabel | null;
  serviceType: QuoteLabel | null;
  vehicleType: QuoteLabel | null;
}

export interface ShipmentQuote {
  status: "VALID" | "FAILED";
  /** Valid for this order, matching its stored inputs and not expired: confirmation may proceed. */
  usable: boolean;
  quotedAt: string | null;
  expiresAt: string | null;
  currency: string | null;
  lastError: string | null;
  configuration: ShipmentQuoteConfiguration | null;
}

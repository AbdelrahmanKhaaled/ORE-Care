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

/** ACTIVE products whose sellable stock is at or below their threshold (lowest first). */
export interface LowStockItem {
  productId: string;
  productName: string;
  sku: string | null;
  erpAvailable: number;
  reservedQuantity: number;
  sellable: number;
  lowStockThreshold: number;
}

export interface DashboardStats {
  totals: {
    users: number;
    orders: number;
    revenue: number;
    pendingOrders: number;
    deliveredOrders: number;
    lowStockProducts: number;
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
  productName: string;
  brandName: string;
  sku: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface ErpApproval {
  status: 'PENDING' | 'APPROVED';
  approvedAt: string | null;
  invoiceNumber: string | null;
}

export type RefundRequestStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'PROCESSING' | 'REFUNDED' | 'FAILED' | 'UNKNOWN' | 'EXCHANGED';

/** REFUND (return for refund), EXCHANGE, CANCELLATION (delayed-order cancellation for review). */
export type AfterSalesRequestType = 'REFUND' | 'EXCHANGE' | 'CANCELLATION';
export type InspectionOutcome = 'RESELLABLE' | 'OPENED' | 'DAMAGED' | 'DEFECTIVE' | 'NOT_RECEIVED';

export interface RefundRequestItem {
  orderItemId: string;
  productName: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  amount: number;
  receivedQuantity?: number | null;
  inspectionOutcome?: InspectionOutcome | null;
  restockQuantity?: number | null;
  replacementProductId?: string | null;
  replacementProductName?: string | null;
  replacementUnitPrice?: number | null;
}

export interface RefundRequestHistoryEntry {
  fromStatus: RefundRequestStatus | null;
  toStatus: RefundRequestStatus;
  /** Customer-facing note of the step. */
  note: string | null;
  createdAt: string;
  changedBy?: string | null;
}

/** Administrator view of a post-delivery refund request. */
export interface RefundRequest {
  id: string;
  orderId: string;
  status: RefundRequestStatus;
  isFullRefund: boolean;
  reasonCode: string | null;
  reason: string;
  requestedAmount: number;
  approvedAmount: number | null;
  currency: string;
  method: string;
  reviewNote: string | null;
  moneyReturned: boolean;
  awaitingPayoutDetails: boolean;
  payoutMethod: 'IBAN' | 'EWALLET' | null;
  /** Masked payout destination, e.g. "•••• 7519". The full value is never returned. */
  payoutMask: string | null;
  items: RefundRequestItem[];
  history: RefundRequestHistoryEntry[];
  createdAt: string;
  reviewedAt: string | null;
  processedAt: string | null;
  attempts: number;
  lastError: string | null;
  payoutReference: string | null;
  updatedAt?: string;
  requestType?: AfterSalesRequestType;
  /** An unresolved / exceptional policy point must be decided by an administrator. */
  reviewRequired?: boolean;
  reviewReasons?: string[] | null;
  policyVersion?: string | null;
  policyEvaluation?: { action?: string; decision?: { status: string; rules: string[]; reasons: string[]; deadline: string | null;
    message: { en: string; ar: string } | null }; policyStatus?: string; receipt?: { receivedAt: string | null; source: string | null } } | null;
  returnReceivedAt?: string | null;
  inspectedAt?: string | null;
  refundDueAt?: string | null;
  priceDifference?: { amount: number; status: string | null; direction: 'CUSTOMER_PAYS' | 'STORE_REFUNDS' | 'NONE' } | null;
  evidence?: Array<{ id: string; mimeType: string; sizeBytes: number; createdAt: string }>;
  overrideReason?: string | null;
  order?: { orderNumber: string; status: OrderStatus; fulfillmentType: 'DELIVERY' | 'PICKUP'; customerName: string; customerPhone: string; totalAmount: number };
}

export interface RefundRequestsResponse {
  items: RefundRequest[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface OrderDetail
  extends Omit<OrderSummary, 'itemCount' | 'customerName' | 'customerPhone' | 'paymentMethod' | 'paymentStatus'> {
  pickup?: { branchId: string; branchName: string; branchAddress: string; pickupCode: string; estimatedReadyAt: string | null; readyAt: string | null; pickedUpAt: string | null;
    branch?: { id: string; name: string; address: string | null; fullAddress: string | null; district: string | null; city: string | null; phone: string | null } } | null;
  /** INBUCO ERP approval of a confirmed order; null for PENDING / CANCELLED orders. CONFIRMED -> PREPARING is refused until APPROVED. */
  erpApproval?: ErpApproval | null;
  canRequestRefund?: boolean;
  erpStatus?: { status: string; attempts: number; lastError: string | null; acceptedAt?: string | null;
    /** INBUCO's own answer to the latest order.created submission (PROCESSED / FAILED / IGNORED). */
    providerStatus?: string | null;
    /** Outgoing order.cancelled state when an admin cancelled an order INBUCO had accepted. */
    cancelStatus?: string | null; cancelLastError?: string | null } | null;
  shipment?: { id: string; provider: string; externalId: string | null; barcode: string | null; invoice: string | null; providerStatus: string | null; operationStatus: string; cost: number | null; cod: number | null; trackingUrl: string | null;
    statusSyncedAt?: string | null; providerCreatedAt?: string | null; createAttempts?: number; lastError?: string | null;
    cancelStatus?: string | null; cancelledAt?: string | null; cancelLastError?: string | null;
    /** Admin-entered shipment reference: 4 letters + 4 digits (e.g. ABCD1234). */
    reference?: string | null; quote?: ShipmentQuote | null;
    normalizedStatus?: string | null; handedOverAt?: string | null; deliveredAt?: string | null; expectedDeliveryDate?: string | null;
    exceptionReason?: string | null } | null;
  /** Carrier expected delivery date (YYYY-MM-DD) when Logestechs returned one; never estimated. */
  expectedDeliveryDate?: string | null;
  tracking?: { carrier: string; status: string | null; rawStatus: string | null; trackingNumber: string | null; trackingUrl: string | null;
    expectedDelivery: { date: string; kind: string | null } | null; handedOverAt: string | null; deliveredAt: string | null;
    lastEventAt: string | null; exception: { reason: string; at: string | null } | null } | null;
  completion?: { state: 'NOT_RECEIVED' | 'AWAITING_CONFIRMATION' | 'COMPLETED' | 'DELIVERED_LEGACY'; receivedAt: string | null;
    receiptConfirmedAt: string | null; autoCompleteDueAt: string | null; completedAt: string | null; source: string | null };
  operationalTimeline?: OperationalTimelineEntry[];
  returnRequest?: { id: string; status: string; reason: string; reviewNote: string | null; createdAt: string } | null;
  canRequestReturn?: boolean;

  fulfillmentType: 'DELIVERY' | 'PICKUP';
  subtotalAmount: number;
  /** Coupon discount on the products. */
  discountAmount: number;
  deliveryFee: number;
  /** Fixed cash-on-delivery fee (5.00 SAR on delivery COD orders), applied at confirmation; included in the total. */
  codFee?: number;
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
    shortAddress?: string | null;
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
// Products (owned by INBUCO ERP; only local enrichment is editable)
// -----------------------------------------------------------------------------

/** ACTIVE = ERP active, ARCHIVED = ERP inactive/deleted. DRAFT is legacy and no longer produced. */
export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type SizeUnit = 'ML' | 'G' | 'OZ' | 'PCS';
export type StockStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

/** Sellable = max(0, erpAvailable - reservedQuantity). */
export interface ProductAvailability {
  erpAvailable: number;
  reservedQuantity: number;
  sellable: number;
  lowStockThreshold: number;
  stockStatus: StockStatus;
}

/** INBUCO stock of one product in one ERP branch. */
export interface BranchStock {
  branchId: string;
  name: string;
  erpAvailable: number;
}

export interface ProductSummary {
  id: string;
  erpExternalId: string;
  name: string;
  nameAr: string | null;
  nameEn: string | null;
  slug: string;
  sku: string | null;
  barcode: string | null;
  status: ProductStatus;
  isFeatured: boolean;
  brand: { id: string; name: string } | null;
  primaryImage: string | null;
  categories: Array<{ id: string; name: string }>;
  price: number;
  regularPrice: number;
  salePrice: number | null;
  compareAtPrice: number | null;
  onSale: boolean;
  currency: string;
  availability: ProductAvailability;
  erpUpdatedAt: string | null;
  erpSyncedAt: string | null;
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

export interface ProductTag {
  id: string;
  name: string;
  slug: string;
}

export interface ProductDetail extends Omit<ProductSummary, 'categories'> {
  shortDescription: string | null;
  description: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  erpPrice: number | null;
  pricesIncludeVat: boolean;
  vatRate: number | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  /** Local enrichment (editable). */
  howToUse: string | null;
  ingredients: string | null;
  keyIngredient: string | null;
  tags: ProductTag[];
  categories: Array<{ id: string; name: string; slug: string }>;
  skinTypes: SkinOption[];
  skinConcerns: SkinOption[];
  beautyGoals: SkinOption[];
  images: ProductImage[];
  branches: BranchStock[];
}

// -----------------------------------------------------------------------------
// Categories & Brands (read-only, synchronised from INBUCO)
// -----------------------------------------------------------------------------

export interface CategoryItem {
  id: string;
  erpExternalId: string | null;
  erpCode: string | null;
  parentId: string | null;
  parent: { id: string; name: string } | null;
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
  erpUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Derived from the brand text of ERP products. */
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
// Branches (read-only, synchronised from INBUCO)
// -----------------------------------------------------------------------------

export interface AdminBranch {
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
  erpSyncedAt: string | null;
}

// -----------------------------------------------------------------------------
// Inventory (ERP stock + local reservations)
// -----------------------------------------------------------------------------

export interface InventoryItem {
  productId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  /** INBUCO stock (sum of the branch rows); set only by the synchronisation. */
  erpAvailable: number;
  /** Units reserved locally by orders INBUCO has not reflected yet. */
  reservedQuantity: number;
  sellable: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  stockStatus: StockStatus;
  status: ProductStatus;
  branches: BranchStock[];
  erpSyncedAt: string | null;
}

/** Only SALE (reserve) and ORDER_CANCELLED (release) are created now; the rest are legacy rows. */
export type StockMovementType = 'SALE' | 'ORDER_CANCELLED' | 'RESTOCK' | 'ADJUSTMENT' | 'RETURN';

export interface AdminStockMovement {
  id: string;
  productId: string;
  type: StockMovementType;
  /** Change of the sellable quantity. */
  quantityDelta: number;
  /** Sellable quantity after the change. */
  quantityAfter: number;
  orderId: string | null;
  performedBy: string | null;
  note: string | null;
  createdAt: string;
  performer: { id: string; fullName: string } | null;
}

export interface ProductMovementsResponse extends PaginatedResult<AdminStockMovement> {
  product: InventoryItem;
}

// -----------------------------------------------------------------------------
// ERP synchronisation (INBUCO)
// -----------------------------------------------------------------------------

/** Runs an admin can start. */
export type ErpSyncType = 'FULL' | 'INCREMENTAL' | 'STOCK';
/** Every recorded run type, including the scheduled 24-hour reconciliation. */
export type ErpSyncRunType = ErpSyncType | 'RECONCILIATION';
export type ErpSyncStatus = 'RUNNING' | 'SUCCESS' | 'FAILED';

type ErpCounters<K extends string> = Partial<Record<K, number>>;

/** Per-resource counters written by the synchronisation; every key is optional. */
export interface ErpSyncSummary {
  store?: unknown;
  branches?: ErpCounters<'created' | 'updated' | 'deactivated' | 'invalid'>;
  categories?: ErpCounters<'created' | 'updated' | 'deactivated' | 'invalid' | 'orphanParents'>;
  products?: ErpCounters<
    | 'fetched'
    | 'created'
    | 'updated'
    | 'archived'
    | 'reactivated'
    | 'stale'
    | 'invalid'
    | 'skuConflicts'
    | 'unknownCategory'
    | 'unknownBranch'
    | 'brandsCreated'
  >;
  stock?: ErpCounters<'fetched' | 'updated' | 'unknownProducts' | 'unknownBranch' | 'invalid'>;
  warnings?: string[];
  checkpoint?: unknown;
}

export interface ErpSyncRun {
  id: string;
  type: ErpSyncRunType;
  status: ErpSyncStatus;
  startedAt: string;
  finishedAt: string | null;
  triggeredBy: string | null;
  summary: ErpSyncSummary | null;
  error: string | null;
}

export interface ErpSyncStatusResponse {
  store: {
    erpExternalId: string;
    name: string;
    currency: string;
    pricesIncludeVat: boolean;
    syncedAt: string;
    updatedAt: string;
  } | null;
  checkpoint: { value: string; updatedAt: string } | null;
  isRunning: boolean;
  lastRun: ErpSyncRun | null;
  lastSuccessfulRun: ErpSyncRun | null;
  lastFailedRun: ErpSyncRun | null;
  counts: { products: number; activeProducts: number; categories: number; activeBranches: number };
}

export interface ErpSyncStarted {
  runId: string;
  status: 'RUNNING';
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
  /** The answers themselves need a separate permission: `UserSkinProfile`. */
  hasSkinProfile: boolean;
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

type AnswerStatus = 'NOT_ANSWERED' | 'UNKNOWN' | 'NONE' | 'NO_PREFERENCE' | 'SELECTED';
interface BilingualName {
  nameEn: string;
  nameAr: string | null;
}

/** `GET /admin/users/:id/skin-profile`: what the customer answered. Reading it is recorded in the audit log. */
export interface UserSkinProfile {
  age: { range: 'UNDER_18' | 'AGE_18_25' | 'AGE_25_35' | 'AGE_35_PLUS' | null; source: 'DATE_OF_BIRTH' | 'ANSWER' | null };
  profile: {
    provenance: 'QUESTIONNAIRE' | 'EARLIER_FORM';
    completion: { status: 'INCOMPLETE' | 'COMPLETE' };
    skinType: { status: AnswerStatus; value: BilingualName | null };
    sensitivity: { status: AnswerStatus; value: string | null };
    concerns: { status: AnswerStatus; values: BilingualName[] };
    goals: { status: AnswerStatus; values: BilingualName[] };
    allergies: { status: AnswerStatus; ingredients: BilingualName[]; hasUnlisted: boolean };
    preferences: {
      currentRoutine: string | null;
      routineComplexity: string | null;
      textures: string[] | null;
      fragrance: string | null;
      productPreference: string | null;
    };
  };
  submittedAt: string;
  updatedAt: string;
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
  /** The INBUCO branch the order ships from (sent to INBUCO as branch_id). */
  originBranchId: string;
  /** Exactly 4 letters + 4 digits, e.g. ABCD1234. */
  shipmentReference: string;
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
  request: Omit<ShipmentQuoteRequest, "originBranchId" | "destinationCityId" | "shipmentReference">;
  origin: { region: QuoteLabel; branch: { id: string; name: string; addressLine: string | null; erpExternalId?: string } | null };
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

/** `GET/PATCH /admin/settings/shipping`: one rule for every delivery address. */
export interface ShippingSettings {
  shippingFee: number;
  freeShippingThreshold: number;
  currency: string;
  scope: "ALL_REGIONS";
  /** False while the backend serves its initial defaults because nothing was saved yet. */
  isConfigured: boolean;
  updatedAt: string | null;
  updatedBy: { id: string; fullName: string } | null;
}

/** Administrator timeline entry (order events, carrier events, webhook deliveries, background jobs). */
export interface OperationalTimelineEntry {
  kind: 'ORDER_EVENT' | 'SHIPMENT_EVENT' | 'WEBHOOK' | 'JOB';
  type: string;
  occurredAt: string;
  fromStatus?: OrderStatus | null;
  status?: string | null;
  source?: string | null;
  actorType?: string | null;
  actorId?: string | null;
  customerNote?: string | null;
  internalNote?: string | null;
  reasonCode?: string | null;
  providerEventId?: string | null;
  customerVisible?: boolean;
  details?: Record<string, unknown> | null;
}

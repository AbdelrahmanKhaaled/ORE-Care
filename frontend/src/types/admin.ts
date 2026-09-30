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

export interface AnalyticsData {
  range: { from: string | null; to: string | null };
  salesSummary: {
    completedOrders: number;
    revenue: number;
    averageOrderValue: number;
    itemsSold: number;
    ordersByStatus: Record<string, number>;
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
  };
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
  fulfillmentType: 'DELIVERY' | 'PICKUP';
  subtotalAmount: number;
  discountAmount: number;
  deliveryFee: number;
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

export interface InventoryItem {
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: string | null;
  price: number;
  isActive: boolean;
  product: { id: string; name: string; status: ProductStatus };
  quantityOnHand: number;
  lowStockThreshold: number;
  isLowStock: boolean;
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
  orderStats: {
    completedOrders: number;
    totalSpent: number;
  };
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
  product: { id: string; name: string; slug: string };
  reviewer: { id: string; fullName: string };
  createdAt: string;
  updatedAt: string;
}

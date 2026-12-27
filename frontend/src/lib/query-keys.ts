/**
 * Every admin query key starts with "admin" so logout can drop the whole tree,
 * and each resource has one `all` prefix that mutations invalidate.
 */
export const adminKeys = {
  all: ["admin"] as const,

  dashboard: () => ["admin", "dashboard"] as const,

  /** The signed-in admin's own data; excluded when permission changes refetch everything else. */
  me: {
    all: ["admin", "me"] as const,
    permissions: (userId: string) => ["admin", "me", "permissions", userId] as const,
  },

  analytics: (query?: object) => ["admin", "analytics", query ?? {}] as const,

  products: {
    all: ["admin", "products"] as const,
    list: (query: object) => ["admin", "products", "list", query] as const,
    detail: (id: string | null) => ["admin", "products", "detail", id] as const,
  },

  orders: {
    all: ["admin", "orders"] as const,
    list: (query: object) => ["admin", "orders", "list", query] as const,
    detail: (id: string | null) => ["admin", "orders", "detail", id] as const,
    cancellationReasons: () => ["admin", "orders", "cancellation-reasons"] as const,
    timeline: (id: string) => ["admin", "orders", "timeline", id] as const,
  },

  refundRequests: {
    all: ["admin", "refund-requests"] as const,
    list: (query: object) => ["admin", "refund-requests", "list", query] as const,
  },

  inventory: {
    all: ["admin", "inventory"] as const,
    list: (query: object) => ["admin", "inventory", "list", query] as const,
    movements: (productId: string | null, query?: object) =>
      ["admin", "inventory", "movements", productId, query ?? {}] as const,
  },

  users: {
    all: ["admin", "users"] as const,
    list: (query: object) => ["admin", "users", "list", query] as const,
    detail: (id: string | null) => ["admin", "users", "detail", id] as const,
  },

  permissions: {
    all: ["admin", "permissions"] as const,
    catalog: () => ["admin", "permissions", "catalog"] as const,
    user: (userId: string) => ["admin", "permissions", "user", userId] as const,
  },

  reviews: {
    all: ["admin", "reviews"] as const,
    list: (query: object) => ["admin", "reviews", "list", query] as const,
  },

  loyalty: {
    all: ["admin", "loyalty"] as const,
    customers: (query: object) => ["admin", "loyalty", "customers", query] as const,
    customer: (userId: string | null) => ["admin", "loyalty", "customer", userId] as const,
    transactions: (query: object) => ["admin", "loyalty", "transactions", query] as const,
  },

  coupons: {
    all: ["admin", "coupons"] as const,
    list: (query: object) => ["admin", "coupons", "list", query] as const,
    detail: (id: string | null) => ["admin", "coupons", "detail", id] as const,
    redemptions: (query: object) => ["admin", "coupons", "redemptions", query] as const,
  },

  audit: {
    all: ["admin", "audit"] as const,
    list: (query: object) => ["admin", "audit", "list", query] as const,
    detail: (id: string | null) => ["admin", "audit", "detail", id] as const,
  },

  categories: {
    all: ["admin", "categories"] as const,
    list: (query: object) => ["admin", "categories", "list", query] as const,
    detail: (id: string | null) => ["admin", "categories", "detail", id] as const,
  },

  brands: {
    all: ["admin", "brands"] as const,
    list: (query: object) => ["admin", "brands", "list", query] as const,
    detail: (id: string | null) => ["admin", "brands", "detail", id] as const,
  },

  branches: {
    all: ["admin", "branches"] as const,
    list: () => ["admin", "branches", "list"] as const,
  },

  erp: {
    all: ["admin", "erp"] as const,
    status: () => ["admin", "erp", "status"] as const,
    runs: (limit: number) => ["admin", "erp", "runs", limit] as const,
  },

  settings: {
    all: ["admin", "settings"] as const,
    shipping: () => ["admin", "settings", "shipping"] as const,
  },

  banners: {
    all: ["admin", "banners"] as const,
    list: () => ["admin", "banners", "list"] as const,
    detail: (id: string | null) => ["admin", "banners", "detail", id] as const,
  },
};

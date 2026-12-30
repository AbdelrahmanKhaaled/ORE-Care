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

  skinQuestionnaire: {
    all: ["admin", "skin-questionnaire"] as const,
    state: () => ["admin", "skin-questionnaire", "state"] as const,
    preview: () => ["admin", "skin-questionnaire", "preview"] as const,
    versions: () => ["admin", "skin-questionnaire", "versions"] as const,
    version: (version: number) => ["admin", "skin-questionnaire", "versions", version] as const,
  },
  skinRoutine: {
    all: ["admin", "skin-routine"] as const,
    state: () => ["admin", "skin-routine", "state"] as const,
    versions: () => ["admin", "skin-routine", "versions"] as const,
    version: (version: number) => ["admin", "skin-routine", "versions", version] as const,
    coverage: () => ["admin", "skin-routine", "coverage"] as const,
    settings: () => ["admin", "skin-routine", "settings"] as const,
  },
  skinIntelligence: {
    all: ["admin", "skin-intelligence"] as const,
    overview: () => ["admin", "skin-intelligence", "overview"] as const,
    questionnaire: (range: object) => ["admin", "skin-intelligence", "questionnaire", range] as const,
    routines: (range: object) => ["admin", "skin-intelligence", "routines", range] as const,
    recommendations: (range: object) => ["admin", "skin-intelligence", "recommendations", range] as const,
    products: (query: object) => ["admin", "skin-intelligence", "recommended-products", query] as const,
    health: () => ["admin", "skin-intelligence", "health"] as const,
    jobs: (query: object) => ["admin", "skin-intelligence", "jobs", query] as const,
  },
  recommendations: {
    all: ["admin", "recommendations"] as const,
    settings: () => ["admin", "recommendations", "settings"] as const,
    status: () => ["admin", "recommendations", "status"] as const,
  },
  productIntelligence: {
    all: ["admin", "product-intelligence"] as const,
    options: () => ["admin", "product-intelligence", "options"] as const,
    product: (id: string) => ["admin", "product-intelligence", "product", id] as const,
    history: (id: string, page: number) => ["admin", "product-intelligence", "history", id, page] as const,
    summaries: (ids: string[]) => ["admin", "product-intelligence", "summaries", ids] as const,
    library: (kind: string, query: object) => ["admin", "product-intelligence", "library", kind, query] as const,
    productSearch: (search: string) => ["admin", "product-intelligence", "product-search", search] as const,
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

/**
 * Every admin query key starts with "admin" so logout can drop the whole tree,
 * and each resource has one `all` prefix that mutations invalidate.
 */
export const adminKeys = {
  all: ["admin"] as const,

  dashboard: () => ["admin", "dashboard"] as const,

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
  },

  inventory: {
    all: ["admin", "inventory"] as const,
    list: (query: object) => ["admin", "inventory", "list", query] as const,
    movements: (variantId: string | null) => ["admin", "inventory", "movements", variantId] as const,
  },

  users: {
    all: ["admin", "users"] as const,
    list: (query: object) => ["admin", "users", "list", query] as const,
    detail: (id: string | null) => ["admin", "users", "detail", id] as const,
  },

  reviews: {
    all: ["admin", "reviews"] as const,
    list: (query: object) => ["admin", "reviews", "list", query] as const,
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
};

import type { Permission } from "@/lib/permissions";

/** First match wins, so specific paths come before their module prefix. */
const ROUTE_RULES: ReadonlyArray<{ pattern: RegExp; permission: Permission }> = [
  { pattern: /^\/$/, permission: "dashboard.view" },
  { pattern: /^\/analytics(\/|$)/, permission: "analytics.view" },

  { pattern: /^\/products\/create\/?$/, permission: "products.create" },
  { pattern: /^\/products\/[^/]+\/?$/, permission: "products.update" },
  { pattern: /^\/products(\/|$)/, permission: "products.view" },

  { pattern: /^\/categories\/create\/?$/, permission: "categories.create" },
  { pattern: /^\/categories\/[^/]+\/?$/, permission: "categories.update" },
  { pattern: /^\/categories(\/|$)/, permission: "categories.view" },

  { pattern: /^\/brands\/create\/?$/, permission: "brands.create" },
  { pattern: /^\/brands\/[^/]+\/?$/, permission: "brands.update" },
  { pattern: /^\/brands(\/|$)/, permission: "brands.view" },

  { pattern: /^\/banners\/create\/?$/, permission: "banners.create" },
  { pattern: /^\/banners\/[^/]+\/?$/, permission: "banners.update" },
  { pattern: /^\/banners(\/|$)/, permission: "banners.view" },

  { pattern: /^\/inventory(\/|$)/, permission: "inventory.view" },
  { pattern: /^\/orders(\/|$)/, permission: "orders.view" },
  { pattern: /^\/users\/admins\/create\/?$/, permission: "users.manage_admins" },
  { pattern: /^\/users(\/|$)/, permission: "users.view" },
  { pattern: /^\/reviews(\/|$)/, permission: "reviews.view" },
  { pattern: /^\/loyalty(\/|$)/, permission: "loyalty.view" },

  { pattern: /^\/coupons\/create\/?$/, permission: "coupons.create" },
  { pattern: /^\/coupons\/[^/]+\/edit\/?$/, permission: "coupons.update" },
  { pattern: /^\/coupons(\/|$)/, permission: "coupons.view" },

  { pattern: /^\/audit-logs(\/|$)/, permission: "audit.view" },
];

/** Permission needed to open a dashboard path; `null` for paths without a rule. */
export function requiredPermission(pathname: string | null | undefined): Permission | null {
  if (!pathname) return null;
  return ROUTE_RULES.find((rule) => rule.pattern.test(pathname))?.permission ?? null;
}

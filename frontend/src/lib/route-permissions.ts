import type { Permission } from "@/lib/permissions";

/** First match wins, so specific paths come before their module prefix. */
const ROUTE_RULES: ReadonlyArray<{ pattern: RegExp; permission: Permission }> = [
  { pattern: /^\/$/, permission: "dashboard.view" },
  { pattern: /^\/analytics(\/|$)/, permission: "analytics.view" },

  // Product detail is readable with products.view; the enrichment form inside needs products.update.
  { pattern: /^\/products(\/|$)/, permission: "products.view" },
  { pattern: /^\/skin-intelligence\/(library|readiness|approvals|routines)\/?$/, permission: "products.view" },
  { pattern: /^\/skin-intelligence\/questionnaire\/?$/, permission: "skin_questionnaire.open" },
  { pattern: /^\/skin-intelligence\/(routine|recommendation)-analytics\/?$/, permission: "analytics.view" },
  { pattern: /^\/skin-intelligence\/recommendations\/?$/, permission: "settings.view" },
  { pattern: /^\/skin-intelligence\/health\/?$/, permission: "skin_operations.view" },
  { pattern: /^\/skin-intelligence\/history\/?$/, permission: "audit.view" },
  { pattern: /^\/skin-intelligence(\/|$)/, permission: "skin_intelligence.view" },
  { pattern: /^\/categories(\/|$)/, permission: "categories.view" },
  { pattern: /^\/brands(\/|$)/, permission: "brands.view" },
  { pattern: /^\/branches(\/|$)/, permission: "branches.view" },
  { pattern: /^\/erp-sync(\/|$)/, permission: "erp.view" },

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
  { pattern: /^\/settings\/(shipping|recommendations)\/?$/, permission: "settings.view" },
];

/** Permission needed to open a dashboard path; `null` for paths without a rule. */
export function requiredPermission(pathname: string | null | undefined): Permission | null {
  if (!pathname) return null;
  return ROUTE_RULES.find((rule) => rule.pattern.test(pathname))?.permission ?? null;
}

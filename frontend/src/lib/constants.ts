/** English first. Flip these when the Arabic locale is introduced. */
export const APP_LOCALE = "en" as const;
export const APP_DIRECTION = "ltr" as const;

export const ADMIN_ROLES = ["ADMIN", "SUPER_ADMIN"] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const REFRESH_COOKIE = "ore_refresh";

export const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type NavGroup = "Overview" | "Catalog" | "Storefront" | "Operations";

/** Mirrors `Permission` in lib/permissions; kept literal to avoid a circular import. */
export type NavPermission =
  | "dashboard.view"
  | "analytics.view"
  | "products.view"
  | "skin_intelligence.view"
  | "categories.view"
  | "brands.view"
  | "branches.view"
  | "erp.view"
  | "banners.view"
  | "inventory.view"
  | "orders.view"
  | "users.view"
  | "reviews.view"
  | "loyalty.view"
  | "coupons.view"
  | "audit.view"
  | "settings.view";

export interface NavItem {
  title: string;
  href: string;
  group: NavGroup;
  /** False until the matching page ships in a later phase. */
  enabled: boolean;
  /** Hidden from admins without this permission. */
  permission: NavPermission;
}

export const NAV_GROUPS: NavGroup[] = ["Overview", "Catalog", "Storefront", "Operations"];

export const MAIN_NAV: NavItem[] = [
  { title: "Dashboard", href: "/", group: "Overview", enabled: true, permission: "dashboard.view" },
  { title: "Analytics", href: "/analytics", group: "Overview", enabled: true, permission: "analytics.view" },
  { title: "Products", href: "/products", group: "Catalog", enabled: true, permission: "products.view" },
  { title: "Skin Intelligence", href: "/skin-intelligence", group: "Catalog", enabled: true, permission: "skin_intelligence.view" },
  { title: "Categories", href: "/categories", group: "Catalog", enabled: true, permission: "categories.view" },
  { title: "Brands", href: "/brands", group: "Catalog", enabled: true, permission: "brands.view" },
  { title: "Inventory", href: "/inventory", group: "Catalog", enabled: true, permission: "inventory.view" },
  { title: "Branches", href: "/branches", group: "Catalog", enabled: true, permission: "branches.view" },
  { title: "ERP Sync", href: "/erp-sync", group: "Catalog", enabled: true, permission: "erp.view" },
  { title: "Home Banners", href: "/banners", group: "Storefront", enabled: true, permission: "banners.view" },
  { title: "Orders", href: "/orders", group: "Operations", enabled: true, permission: "orders.view" },
  { title: "Users", href: "/users", group: "Operations", enabled: true, permission: "users.view" },
  { title: "Reviews", href: "/reviews", group: "Operations", enabled: true, permission: "reviews.view" },
  { title: "Loyalty Points", href: "/loyalty", group: "Operations", enabled: true, permission: "loyalty.view" },
  { title: "Coupons", href: "/coupons", group: "Operations", enabled: true, permission: "coupons.view" },
  { title: "Audit Logs", href: "/audit-logs", group: "Operations", enabled: true, permission: "audit.view" },
  { title: "Shipping Settings", href: "/settings/shipping", group: "Operations", enabled: true, permission: "settings.view" },
];

/** Nav items the admin may open, in sidebar order. */
export function visibleNav(can: (permission: NavPermission) => boolean): NavItem[] {
  return MAIN_NAV.filter((item) => item.enabled && can(item.permission));
}

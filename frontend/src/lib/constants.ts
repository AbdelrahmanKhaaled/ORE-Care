/** English first. Flip these when the Arabic locale is introduced. */
export const APP_LOCALE = "en" as const;
export const APP_DIRECTION = "ltr" as const;

export const ADMIN_ROLES = ["ADMIN", "SUPER_ADMIN"] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const REFRESH_COOKIE = "ore_refresh";

export const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export type NavGroup = "Overview" | "Catalog" | "Operations";

export interface NavItem {
  title: string;
  href: string;
  group: NavGroup;
  /** False until the matching page ships in a later phase. */
  enabled: boolean;
}

export const NAV_GROUPS: NavGroup[] = ["Overview", "Catalog", "Operations"];

export const MAIN_NAV: NavItem[] = [
  { title: "Dashboard", href: "/", group: "Overview", enabled: true },
  { title: "Analytics", href: "/analytics", group: "Overview", enabled: true },
  { title: "Products", href: "/products", group: "Catalog", enabled: true },
  { title: "Categories", href: "/categories", group: "Catalog", enabled: true },
  { title: "Brands", href: "/brands", group: "Catalog", enabled: true },
  { title: "Inventory", href: "/inventory", group: "Catalog", enabled: true },
  { title: "Orders", href: "/orders", group: "Operations", enabled: true },
  { title: "Users", href: "/users", group: "Operations", enabled: true },
  { title: "Reviews", href: "/reviews", group: "Operations", enabled: true },
];

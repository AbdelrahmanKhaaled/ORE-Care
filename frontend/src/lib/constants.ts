/** English first. Flip these when the Arabic locale is introduced. */
export const APP_LOCALE = "en" as const;
export const APP_DIRECTION = "ltr" as const;

export const ADMIN_ROLES = ["ADMIN", "SUPER_ADMIN"] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const REFRESH_COOKIE = "ore_refresh";

export const REFRESH_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export interface NavItem {
  title: string;
  href: string;
  /** False until the matching page ships in a later phase. */
  enabled: boolean;
}

export const MAIN_NAV: NavItem[] = [
  { title: "Dashboard", href: "/", enabled: true },
  { title: "Products", href: "/products", enabled: false },
  { title: "Categories", href: "/categories", enabled: false },
  { title: "Brands", href: "/brands", enabled: false },
  { title: "Orders", href: "/orders", enabled: false },
  { title: "Inventory", href: "/inventory", enabled: false },
  { title: "Users", href: "/users", enabled: false },
  { title: "Reviews", href: "/reviews", enabled: false },
  { title: "Analytics", href: "/analytics", enabled: false },
];

import { ADMIN_ROLES, type AdminRole } from "@/lib/constants";

/**
 * UI permission names mapped to the backend permission codes they require
 * (see the backend permission catalog). `null` means SUPER_ADMIN only: no
 * code can grant it to an ADMIN.
 */
export const PERMISSION_CODES = {
  "dashboard.view": "DASHBOARD_VIEW",
  "products.view": "PRODUCTS_VIEW",
  "products.create": "PRODUCTS_CREATE",
  "products.update": "PRODUCTS_UPDATE",
  "products.delete": "PRODUCTS_DELETE",
  "categories.view": "CATEGORIES_VIEW",
  "categories.create": "CATEGORIES_CREATE",
  "categories.update": "CATEGORIES_UPDATE",
  "categories.delete": "CATEGORIES_DELETE",
  "brands.view": "BRANDS_VIEW",
  "brands.create": "BRANDS_CREATE",
  "brands.update": "BRANDS_UPDATE",
  "brands.delete": "BRANDS_DELETE",
  "banners.view": "BANNERS_VIEW",
  "banners.create": "BANNERS_CREATE",
  "banners.update": "BANNERS_UPDATE",
  "banners.delete": "BANNERS_DELETE",
  "orders.view": "ORDERS_VIEW",
  "orders.update": "ORDERS_UPDATE_STATUS",
  "orders.cancel": "ORDERS_UPDATE_STATUS",
  "inventory.view": "INVENTORY_VIEW",
  "inventory.update": "INVENTORY_ADJUST",
  "users.view": "USERS_VIEW",
  "users.update": "USERS_UPDATE",
  "users.manage_admins": null,
  "reviews.view": "REVIEWS_VIEW",
  "reviews.moderate": "REVIEWS_MODERATE",
  "loyalty.view": "LOYALTY_VIEW",
  "coupons.view": "COUPONS_VIEW",
  "coupons.create": "COUPONS_CREATE",
  "coupons.update": "COUPONS_UPDATE",
  "analytics.view": "ANALYTICS_VIEW",
  "audit.view": "AUDIT_VIEW",
} as const satisfies Record<string, string | null>;

export type Permission = keyof typeof PERMISSION_CODES;

export const PERMISSIONS = Object.keys(PERMISSION_CODES) as Permission[];

/** What the signed-in admin may do, as loaded from `GET /admin/me/permissions`. */
export interface EffectivePermissions {
  fullAccess: boolean;
  codes: ReadonlySet<string>;
}

export function isAdminRole(role: string | null | undefined): role is AdminRole {
  return ADMIN_ROLES.some((allowed) => allowed === role);
}

export function hasRole(role: string | null | undefined, ...allowed: AdminRole[]): boolean {
  return isAdminRole(role) && allowed.includes(role);
}

/**
 * UI check only; the backend authorizes every request on its own.
 * SUPER_ADMIN always passes. ADMIN passes only with the mapped code assigned;
 * unknown (`null`) permissions deny. Any other role is denied.
 */
export function hasPermission(
  role: string | null | undefined,
  permissions: EffectivePermissions | null,
  permission: Permission
): boolean {
  if (role === "SUPER_ADMIN") return true;
  if (role !== "ADMIN" || !permissions) return false;
  const code = PERMISSION_CODES[permission];
  return code !== null && permissions.codes.has(code);
}

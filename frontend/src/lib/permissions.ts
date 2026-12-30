import { ADMIN_ROLES, type AdminRole } from "@/lib/constants";

/**
 * UI permission names mapped to the backend permission codes they require
 * (see the backend permission catalog). An array means "any of these codes".
 * `null` means SUPER_ADMIN only: no code can grant it to an ADMIN.
 *
 * Products, categories, brands, branches and stock are owned by INBUCO ERP, so
 * there are no create/delete or stock-adjust permissions in the UI any more;
 * `products.update` only covers the local enrichment fields.
 */
export const PERMISSION_CODES = {
  "dashboard.view": "DASHBOARD_VIEW",
  "products.view": "PRODUCTS_VIEW",
  "products.update": "PRODUCTS_UPDATE",
  // Approving puts skin, usage and compatibility data into force; editing it only needs products.update.
  "products.approve_intelligence": "PRODUCT_INTELLIGENCE_APPROVE",
  // Skin Intelligence has a page for each of these. The overview shows only the parts the admin may see.
  "skin_intelligence.view": ["PRODUCTS_VIEW", "SKIN_QUESTIONNAIRE_MANAGE", "ANALYTICS_VIEW", "SETTINGS_VIEW", "SETTINGS_UPDATE", "SKIN_OPERATIONS_MANAGE"],
  "skin_questionnaire.view": ["PRODUCTS_VIEW", "SKIN_QUESTIONNAIRE_MANAGE"],
  // The page shows the questions, how they are used, or both.
  "skin_questionnaire.open": ["PRODUCTS_VIEW", "SKIN_QUESTIONNAIRE_MANAGE", "ANALYTICS_VIEW"],
  // Whoever may approve product intelligence may still publish the structure of routines.
  "skin_routine.publish": ["ROUTINE_TEMPLATE_PUBLISH", "PRODUCT_INTELLIGENCE_APPROVE"],
  "skin_operations.view": ["SETTINGS_VIEW", "SETTINGS_UPDATE", "SKIN_OPERATIONS_MANAGE"],
  "skin_operations.manage": ["SKIN_OPERATIONS_MANAGE", "SETTINGS_UPDATE"],
  "skin_questionnaire.manage": "SKIN_QUESTIONNAIRE_MANAGE",
  // A customer's skin answers and allergies: explicit permission, every access audited.
  "skin_profiles.view": "SKIN_PROFILES_VIEW",
  "categories.view": "CATEGORIES_VIEW",
  "brands.view": "BRANDS_VIEW",
  "branches.view": ["INVENTORY_VIEW", "ORDERS_VIEW"],
  "banners.view": "BANNERS_VIEW",
  "banners.create": "BANNERS_CREATE",
  "banners.update": "BANNERS_UPDATE",
  "banners.delete": "BANNERS_DELETE",
  "orders.view": "ORDERS_VIEW",
  "orders.update": "ORDERS_UPDATE_STATUS",
  "orders.cancel": "ORDERS_UPDATE_STATUS",
  // Decrypting a customer's IBAN / e-wallet to pay a refund: explicit permission, every access audited.
  "refunds.reveal_payout": "REFUNDS_REVEAL_PAYOUT",
  "inventory.view": "INVENTORY_VIEW",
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
  "erp.view": "ERP_VIEW",
  "erp.sync": "ERP_SYNC",
  // Whoever may change the shipping settings may also read them.
  "settings.view": ["SETTINGS_VIEW", "SETTINGS_UPDATE"],
  "settings.update": "SETTINGS_UPDATE",
} as const satisfies Record<string, string | readonly string[] | null>;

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
 * SUPER_ADMIN always passes. ADMIN passes only with (one of) the mapped code(s)
 * assigned; unknown (`null`) permissions deny. Any other role is denied.
 */
export function hasPermission(
  role: string | null | undefined,
  permissions: EffectivePermissions | null,
  permission: Permission
): boolean {
  if (role === "SUPER_ADMIN") return true;
  if (role !== "ADMIN" || !permissions) return false;
  const code: string | readonly string[] | null = PERMISSION_CODES[permission];
  if (code === null) return false;
  return typeof code === "string" ? permissions.codes.has(code) : code.some((c) => permissions.codes.has(c));
}

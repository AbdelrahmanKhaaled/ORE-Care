import { ADMIN_ROLES, type AdminRole } from "@/lib/constants";

export const PERMISSIONS = [
  "dashboard.view",
  "catalog.manage",
  "orders.manage",
  "inventory.manage",
  "users.manage",
  "users.manage_admins",
  "reviews.moderate",
  "analytics.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  ADMIN: [
    "dashboard.view",
    "catalog.manage",
    "orders.manage",
    "inventory.manage",
    "users.manage",
    "reviews.moderate",
    "analytics.view",
  ],
  SUPER_ADMIN: PERMISSIONS,
};

export function isAdminRole(role: string | null | undefined): role is AdminRole {
  return ADMIN_ROLES.some((allowed) => allowed === role);
}

export function hasRole(role: string | null | undefined, ...allowed: AdminRole[]): boolean {
  return isAdminRole(role) && allowed.includes(role);
}

export function hasPermission(role: string | null | undefined, permission: Permission): boolean {
  if (!isAdminRole(role)) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

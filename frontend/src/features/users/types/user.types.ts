import type { UserRole, UserStatus } from "@/types/admin";

export type { UserRole, UserStatus };

/** Users page switcher: storefront customers, or dashboard staff (admins and super admins). */
export type UserTab = "customers" | "admins";

/** `STAFF` asks the API for ADMIN and SUPER_ADMIN accounts together. */
export type UserRoleFilter = UserRole | "STAFF";

export interface UserFilterValues {
  search: string;
  /** The customers tab always sends CUSTOMER; the admins tab sends STAFF, ADMIN or SUPER_ADMIN. */
  role: UserRoleFilter;
  status: UserStatus | "";
}

/** Minimal shape needed to decide on and perform a status change. */
export interface ManagedUser {
  id: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
}

export interface StatusActor {
  id: string;
  role: UserRole;
}

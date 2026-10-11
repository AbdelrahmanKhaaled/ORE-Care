import type { UserStatus } from "@/types/admin";
import type { ManagedUser, StatusActor, UserFilterValues, UserTab } from "../types/user.types";

export const EMPTY_USER_FILTERS: UserFilterValues = { search: "", role: "CUSTOMER", status: "" };

export function emptyFiltersFor(tab: UserTab): UserFilterValues {
  return { ...EMPTY_USER_FILTERS, role: tab === "admins" ? "STAFF" : "CUSTOMER" };
}

export function tabFromParam(value: string | string[] | undefined): UserTab {
  return value === "admins" ? "admins" : "customers";
}

/** The tab's default role (CUSTOMER or STAFF) is not "filtering"; narrowing admins to one role is. */
export function hasActiveUserFilters(filters: UserFilterValues): boolean {
  return (
    filters.search.trim() !== "" || filters.status !== "" || (filters.role !== "CUSTOMER" && filters.role !== "STAFF")
  );
}

export function nextStatus(status: UserStatus): UserStatus {
  return status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
}

/**
 * Mirrors the backend rules: ADMIN manages customers, SUPER_ADMIN manages customers and admins,
 * nobody changes their own account or a SUPER_ADMIN. Returns why the change is blocked, or null.
 */
export function statusRestriction(actor: StatusActor | null, target: Pick<ManagedUser, "id" | "role">): string | null {
  if (!actor) return "Sign in again to manage accounts.";
  if (actor.id === target.id) return "You can't change the status of your own account.";
  if (target.role === "SUPER_ADMIN") return "Super admin accounts can't be suspended from the dashboard.";
  if (target.role === "ADMIN" && actor.role !== "SUPER_ADMIN") return "Only a super admin can manage admin accounts.";
  return null;
}

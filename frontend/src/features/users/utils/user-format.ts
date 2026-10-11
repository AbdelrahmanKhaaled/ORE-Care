import type { UserRole, UserSkinProfile, UserStatus } from "@/types/admin";
import type { UserRoleFilter } from "../types/user.types";

export const ROLE_LABEL: Record<UserRole, string> = {
  CUSTOMER: "Customer",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super admin",
};

export const ROLE_FILTER_LABEL: Record<UserRoleFilter, string> = {
  CUSTOMER: "Customers",
  STAFF: "All admins",
  ADMIN: "Admins",
  SUPER_ADMIN: "Super admins",
};

export const STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
};

export const AGE_RANGE_LABEL: Record<UserSkinProfile["ageRange"], string> = {
  AGE_18_25: "18–25",
  AGE_25_35: "25–35",
  AGE_35_PLUS: "35+",
};

export const PREFERENCE_LABEL: Record<UserSkinProfile["productPreference"], string> = {
  NATURAL: "Natural ingredients",
  PREMIUM: "Premium products",
  SIMPLE_ROUTINE: "Simple routine",
};

export const GENDER_LABEL: Record<string, string> = {
  FEMALE: "Female",
  MALE: "Male",
  PREFER_NOT_TO_SAY: "Prefer not to say",
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function formatRating(value: number | null): string {
  return value === null ? "—" : value.toFixed(1);
}

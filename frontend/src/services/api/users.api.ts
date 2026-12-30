import { get, patch, post } from "./client";
import type {
  PaginatedResult,
  PermissionSummary,
  UserSummary,
  UserDetail,
  UserSkinProfile,
  UserStatus,
  UserRole,
} from "@/types/admin";

export interface UserListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: UserStatus;
  /** `STAFF` lists ADMIN and SUPER_ADMIN accounts together. */
  role?: UserRole | "STAFF";
}

export type StaffRole = Extract<UserRole, "ADMIN" | "SUPER_ADMIN">;

export interface CreateAdminInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  role: StaffRole;
  /** Ignored for SUPER_ADMIN, which has every permission. */
  permissions: string[];
}

export interface CreatedAdmin {
  id: string;
  fullName: string;
  email: string;
  phoneE164: string;
  role: StaffRole;
  status: UserStatus;
  permissions: PermissionSummary[];
}

export async function getUsers(query?: UserListQuery): Promise<PaginatedResult<UserSummary>> {
  return get<PaginatedResult<UserSummary>>("/admin/users", query as Record<string, unknown>);
}

export async function getUserById(id: string): Promise<UserDetail> {
  return get<UserDetail>(`/admin/users/${id}`);
}

/** Needs SKIN_PROFILES_VIEW; the API records who opened it. */
export async function getUserSkinProfile(id: string): Promise<UserSkinProfile> {
  return get<UserSkinProfile>(`/admin/users/${id}/skin-profile`);
}

export async function updateUserStatus(id: string, status: UserStatus): Promise<UserDetail> {
  return patch<UserDetail>(`/admin/users/${id}/status`, { status });
}

export async function createAdmin(input: CreateAdminInput): Promise<CreatedAdmin> {
  return post<CreatedAdmin>("/admin/users/admins", input);
}

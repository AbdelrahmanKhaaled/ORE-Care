import { get, patch } from "./client";
import type {
  PaginatedResult,
  UserSummary,
  UserDetail,
  UserStatus,
  UserRole,
} from "@/types/admin";

export interface UserListQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: UserStatus;
  role?: UserRole;
}

export async function getUsers(query?: UserListQuery): Promise<PaginatedResult<UserSummary>> {
  return get<PaginatedResult<UserSummary>>("/admin/users", query as Record<string, unknown>);
}

export async function getUserById(id: string): Promise<UserDetail> {
  return get<UserDetail>(`/admin/users/${id}`);
}

export async function updateUserStatus(id: string, status: UserStatus): Promise<UserDetail> {
  return patch<UserDetail>(`/admin/users/${id}/status`, { status });
}

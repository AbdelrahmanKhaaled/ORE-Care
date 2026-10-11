import { get, patch } from "./client";
import type { AdminPermissionView, MyPermissions, PermissionModuleGroup } from "@/types/admin";

export interface UpdateUserPermissionsBody {
  permissions: string[];
  expectedVersion?: string;
}

export async function getPermissionCatalog(): Promise<PermissionModuleGroup[]> {
  return get<PermissionModuleGroup[]>("/admin/permissions");
}

export async function getMyPermissions(): Promise<MyPermissions> {
  return get<MyPermissions>("/admin/me/permissions");
}

export async function getUserPermissions(userId: string): Promise<AdminPermissionView> {
  return get<AdminPermissionView>(`/admin/users/${userId}/permissions`);
}

export async function updateUserPermissions(userId: string, body: UpdateUserPermissionsBody): Promise<AdminPermissionView> {
  return patch<AdminPermissionView>(`/admin/users/${userId}/permissions`, body);
}

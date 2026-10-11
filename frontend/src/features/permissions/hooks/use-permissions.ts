"use client";

import { useQuery } from "@tanstack/react-query";
import { getPermissionCatalog, getUserPermissions } from "@/services/api/permissions.api";
import { adminKeys } from "@/lib/query-keys";
import type { AdminPermissionView, PermissionModuleGroup } from "../types/permission.types";

export function usePermissionCatalog() {
  return useQuery<PermissionModuleGroup[]>({
    queryKey: adminKeys.permissions.catalog(),
    queryFn: getPermissionCatalog,
    staleTime: 1000 * 60 * 10,
  });
}

export function useUserPermissions(userId: string, enabled = true) {
  return useQuery<AdminPermissionView>({
    queryKey: adminKeys.permissions.user(userId),
    queryFn: () => getUserPermissions(userId),
    enabled,
    staleTime: 0,
  });
}

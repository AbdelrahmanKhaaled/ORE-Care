"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getMyPermissions } from "@/services/api/permissions.api";
import { adminKeys } from "@/lib/query-keys";
import { hasPermission, type EffectivePermissions, type Permission } from "@/lib/permissions";
import { useAuthStore } from "@/stores/auth.store";
import type { AdminRole } from "@/lib/constants";
import type { MyPermissions } from "@/types/admin";

/** How often an open dashboard re-reads its own permissions to pick up changes made elsewhere. */
export const MY_PERMISSIONS_REFRESH_MS = 60_000;

const FULL_ACCESS: EffectivePermissions = { fullAccess: true, codes: new Set() };

interface SelectedPermissions extends EffectivePermissions {
  version: string;
}

function toEffective(data: MyPermissions): SelectedPermissions {
  return { fullAccess: data.fullAccess, codes: new Set(data.permissions), version: data.version };
}

export type PermissionStatus = "ready" | "loading" | "error" | "none";

export interface PermissionState {
  role: AdminRole | undefined;
  /** `null` until known; checks treat it as "no permission". */
  permissions: EffectivePermissions | null;
  version: string | undefined;
  status: PermissionStatus;
  error: unknown;
  isFetching: boolean;
  refetch: () => void;
}

/**
 * Effective permissions of the signed-in admin. SUPER_ADMIN never waits for the
 * network; ADMIN permissions come from `GET /admin/me/permissions`.
 */
export function usePermissionState(): PermissionState {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const isAdmin = status === "authenticated" && user?.role === "ADMIN";

  const query = useQuery({
    queryKey: adminKeys.me.permissions(user?.id ?? "anonymous"),
    queryFn: getMyPermissions,
    select: toEffective,
    enabled: isAdmin,
    staleTime: 30_000,
    refetchInterval: isAdmin ? MY_PERMISSIONS_REFRESH_MS : false,
    refetchOnWindowFocus: true,
  });

  const base = { role: user?.role, error: query.error, isFetching: query.isFetching, refetch: () => void query.refetch() };

  if (status !== "authenticated" || !user) return { ...base, permissions: null, version: undefined, status: "none" };
  if (user.role === "SUPER_ADMIN") return { ...base, permissions: FULL_ACCESS, version: undefined, status: "ready" };
  if (user.role !== "ADMIN") return { ...base, permissions: null, version: undefined, status: "none" };
  if (query.data) return { ...base, permissions: query.data, version: query.data.version, status: "ready" };
  if (query.error) return { ...base, permissions: null, version: undefined, status: "error" };
  return { ...base, permissions: null, version: undefined, status: "loading" };
}

export function useCan(permission: Permission): boolean {
  const { role, permissions } = usePermissionState();
  return hasPermission(role, permissions, permission);
}

/** Bound checker for filtering lists such as the sidebar. */
export function usePermissionChecker(): (permission: Permission) => boolean {
  const { role, permissions } = usePermissionState();
  return React.useCallback((permission: Permission) => hasPermission(role, permissions, permission), [role, permissions]);
}

/**
 * When the signed-in admin's permissions change (another super admin edited
 * them), refetch every cached admin query so newly granted data loads and
 * revoked screens re-evaluate, then tell the admin.
 */
export function usePermissionSync(): void {
  const queryClient = useQueryClient();
  const { version } = usePermissionState();
  const previous = React.useRef<string | undefined>(undefined);

  React.useEffect(() => {
    if (!version) return;
    const before = previous.current;
    previous.current = version;
    if (before === undefined || before === version) return;

    void queryClient.invalidateQueries({
      predicate: (query) => query.queryKey[0] === "admin" && query.queryKey[1] !== "me",
    });
    toast.info("Your permissions were updated. The dashboard now reflects your current access.");
  }, [queryClient, version]);
}

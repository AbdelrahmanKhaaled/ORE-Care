"use client";

import type { ReactNode } from "react";
import { hasPermission, type Permission } from "@/lib/permissions";
import { useAuthStore } from "@/stores/auth.store";

export function useCan(permission: Permission): boolean {
  const role = useAuthStore((state) => state.user?.role);
  return hasPermission(role, permission);
}

/** UI gate only; the backend enforces the same permission on every request. */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return useCan(permission) ? children : fallback;
}

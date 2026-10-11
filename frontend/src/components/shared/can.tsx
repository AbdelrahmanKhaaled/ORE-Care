"use client";

import type { ReactNode } from "react";
import { useCan } from "@/features/permissions/hooks/use-my-permissions";
import type { Permission } from "@/lib/permissions";

export { useCan };

/**
 * UI gate only; the backend enforces the same permission on every request.
 * Renders `fallback` while the admin's permissions are still loading, so
 * protected actions never flash into view.
 */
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

"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { useCan } from "@/components/shared/can";
import type { Permission } from "@/lib/permissions";

/**
 * A link to a page guarded by `permission`. Without it the admin would land on an
 * access-denied screen, so the children render as plain text (or `fallback`) instead.
 */
export function PermissionLink({
  permission,
  fallback,
  fallbackClassName,
  children,
  ...props
}: ComponentProps<typeof Link> & {
  permission: Permission;
  fallback?: ReactNode;
  fallbackClassName?: string;
}) {
  if (useCan(permission)) {
    return <Link {...props}>{children}</Link>;
  }
  if (fallback !== undefined) return fallback;
  return <span className={fallbackClassName}>{children}</span>;
}

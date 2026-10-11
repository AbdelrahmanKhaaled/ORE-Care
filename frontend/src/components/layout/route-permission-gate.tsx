"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ShieldQuestionIcon } from "lucide-react";
import { AccessDenied } from "@/components/shared/access-denied";
import { LoadingSpinner } from "@/components/shared/loading-spinner";
import { ErrorState } from "@/components/ui/errors";
import { usePermissionChecker, usePermissionState } from "@/features/permissions/hooks/use-my-permissions";
import { visibleNav } from "@/lib/constants";
import { requiredPermission } from "@/lib/route-permissions";

/**
 * Blocks dashboard pages the admin has no permission for, including pages
 * opened by URL. Nothing renders until permissions are known.
 */
export function RoutePermissionGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { status, isFetching, refetch } = usePermissionState();
  const can = usePermissionChecker();
  const permission = requiredPermission(pathname);

  if (status === "loading") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <LoadingSpinner label="Checking your access" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <ErrorState
        icon={ShieldQuestionIcon}
        title="Couldn't load your permissions"
        message="Your access can't be confirmed right now, so pages stay hidden. Try again in a moment."
        onRetry={refetch}
        isRetrying={isFetching}
      />
    );
  }

  if (permission && !can(permission)) {
    const home = visibleNav(can)[0];
    return (
      <AccessDenied
        description={
          home
            ? "Your account doesn't include the permission this page needs. Ask a super admin if you need it."
            : "Your account has no dashboard permissions yet. Ask a super admin to grant the access you need."
        }
        home={home ? { href: home.href, title: home.title } : undefined}
      />
    );
  }

  return children;
}

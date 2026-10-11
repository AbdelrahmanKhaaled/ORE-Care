"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";
import type { Permission } from "@/lib/permissions";

export function CouponAccessGate({ children, permission = "coupons.view" }: { children: ReactNode; permission?: Permission }) {
  return (
    <Can
      permission={permission}
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to this coupon page"
          description={`Ask a super admin to grant the ${permission} permission to your account.`}
        />
      }
    >
      {children}
    </Can>
  );
}

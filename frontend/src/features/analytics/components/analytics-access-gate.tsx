"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";

export function AnalyticsAccessGate({ children }: { children: ReactNode }) {
  return (
    <Can
      permission="analytics.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to analytics"
          description="Ask a super admin to grant the analytics.view permission to your account."
        />
      }
    >
      {children}
    </Can>
  );
}

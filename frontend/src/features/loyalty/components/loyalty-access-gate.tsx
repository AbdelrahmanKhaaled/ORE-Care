"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";

export function LoyaltyAccessGate({ children }: { children: ReactNode }) {
  return (
    <Can
      permission="loyalty.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to loyalty points"
          description="Ask a super admin to grant the loyalty.view permission to your account."
        />
      }
    >
      {children}
    </Can>
  );
}

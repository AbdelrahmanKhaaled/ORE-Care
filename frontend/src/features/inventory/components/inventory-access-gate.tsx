"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";

export function InventoryAccessGate({ children }: { children: ReactNode }) {
  return (
    <Can
      permission="inventory.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to inventory"
          description="Ask a super admin to grant the inventory.view permission to your account."
        />
      }
    >
      {children}
    </Can>
  );
}

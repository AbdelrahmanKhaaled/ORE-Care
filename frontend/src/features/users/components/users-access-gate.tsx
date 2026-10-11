"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";

export function UsersAccessGate({ children }: { children: ReactNode }) {
  return (
    <Can
      permission="users.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to users"
          description="Ask a super admin to grant the users.view permission to your account."
        />
      }
    >
      {children}
    </Can>
  );
}

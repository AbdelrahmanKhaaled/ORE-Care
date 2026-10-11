"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";

export function AuditLogsAccessGate({ children }: { children: ReactNode }) {
  return (
    <Can
      permission="audit.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to audit logs"
          description="Ask a super admin to grant the audit.view permission to your account."
        />
      }
    >
      {children}
    </Can>
  );
}

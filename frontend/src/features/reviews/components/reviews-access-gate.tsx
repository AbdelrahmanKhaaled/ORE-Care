"use client";

import type { ReactNode } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { EmptyState } from "@/components/ui/errors";

export function ReviewsAccessGate({ children }: { children: ReactNode }) {
  return (
    <Can
      permission="reviews.view"
      fallback={
        <EmptyState
          icon={ShieldAlertIcon}
          title="You don't have access to reviews"
          description="Ask a super admin to grant the reviews.view permission to your account."
        />
      }
    >
      {children}
    </Can>
  );
}

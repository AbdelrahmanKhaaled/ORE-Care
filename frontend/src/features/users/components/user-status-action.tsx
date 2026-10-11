"use client";

import * as React from "react";
import { LockIcon, ShieldAlertIcon, ShieldCheckIcon } from "lucide-react";
import { Can } from "@/components/shared/can";
import { BrandButton } from "@/design-system/components/buttons";
import { useAuthStore } from "@/stores/auth.store";
import type { ManagedUser } from "../types/user.types";
import { statusRestriction } from "../utils/user-status";
import { UserStatusDialog } from "./user-status-dialog";

/**
 * Suspend / reactivate control gated by `users.update` and the backend role rules.
 * `compact` renders an icon button for table rows; otherwise a labelled button with the reason when blocked.
 */
export function UserStatusAction({ user, compact = false }: { user: ManagedUser; compact?: boolean }) {
  const actor = useAuthStore((state) => state.user);
  const [isOpen, setIsOpen] = React.useState(false);
  const restriction = statusRestriction(actor ? { id: actor.id, role: actor.role } : null, user);
  const isActive = user.status === "ACTIVE";
  const label = isActive ? `Suspend ${user.fullName}` : `Reactivate ${user.fullName}`;

  return (
    <Can permission="users.update">
      {restriction ? (
        compact ? (
          <span
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground/60"
            title={restriction}
          >
            <LockIcon className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{restriction}</span>
          </span>
        ) : (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <LockIcon className="size-3.5 shrink-0" aria-hidden="true" />
            {restriction}
          </p>
        )
      ) : (
        <>
          <BrandButton
            variant={isActive ? "dangerOutline" : "brandOutline"}
            size={compact ? "iconSm" : "sm"}
            onClick={() => setIsOpen(true)}
            title={compact ? label : undefined}
            aria-label={compact ? label : undefined}
            leftIcon={
              compact ? undefined : isActive ? (
                <ShieldAlertIcon className="size-3.5" />
              ) : (
                <ShieldCheckIcon className="size-3.5" />
              )
            }
          >
            {compact ? (
              isActive ? (
                <ShieldAlertIcon className="size-3.5" aria-hidden="true" />
              ) : (
                <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
              )
            ) : isActive ? (
              "Suspend account"
            ) : (
              "Reactivate account"
            )}
          </BrandButton>
          {isOpen ? <UserStatusDialog user={user} onClose={() => setIsOpen(false)} /> : null}
        </>
      )}
    </Can>
  );
}

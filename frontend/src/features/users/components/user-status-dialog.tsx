"use client";

import { AlertTriangleIcon, ArrowRightIcon, CheckCircle2Icon } from "lucide-react";
import { ModalDialog } from "@/design-system/components/modals";
import { BrandButton } from "@/design-system/components/buttons";
import { cn } from "@/lib/utils";
import { useUpdateUserStatus } from "../hooks/use-update-user-status";
import type { ManagedUser } from "../types/user.types";
import { ROLE_LABEL } from "../utils/user-format";
import { nextStatus } from "../utils/user-status";
import { RoleBadge, UserAvatar, UserStatusBadge } from "./user-badges";

interface UserStatusDialogProps {
  user: ManagedUser;
  onClose: () => void;
}

export function UserStatusDialog({ user, onClose }: UserStatusDialogProps) {
  const mutation = useUpdateUserStatus();
  const target = nextStatus(user.status);
  const isSuspend = target === "SUSPENDED";

  function close() {
    if (!mutation.isPending) onClose();
  }

  function confirm() {
    mutation.mutate({ id: user.id, status: target }, { onSettled: onClose });
  }

  return (
    <ModalDialog
      isOpen
      onClose={close}
      title={isSuspend ? "Suspend account?" : "Reactivate account?"}
      description={`${ROLE_LABEL[user.role]} account`}
      footer={
        <>
          <BrandButton variant="outline" size="sm" onClick={close} disabled={mutation.isPending}>
            Keep as is
          </BrandButton>
          <BrandButton
            variant={isSuspend ? "destructive" : "primary"}
            size="sm"
            onClick={confirm}
            isLoading={mutation.isPending}
            autoFocus
          >
            {isSuspend ? "Suspend account" : "Reactivate account"}
          </BrandButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-3">
          <UserAvatar name={user.fullName} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground">{user.fullName}</p>
            <RoleBadge role={user.role} className="mt-0.5 text-[10px]" />
          </div>
          <div className="flex items-center gap-1.5">
            <UserStatusBadge status={user.status} />
            <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <UserStatusBadge status={target} />
          </div>
        </div>

        <p
          className={cn(
            "flex items-start gap-2 rounded-lg p-3 text-xs leading-relaxed",
            isSuspend
              ? "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
              : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          )}
        >
          {isSuspend ? (
            <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          )}
          {isSuspend
            ? `${user.fullName} will be signed out of every device and won't be able to sign in or place orders until reactivated.`
            : `${user.fullName} will be able to sign in again right away.`}
        </p>
      </div>
    </ModalDialog>
  );
}

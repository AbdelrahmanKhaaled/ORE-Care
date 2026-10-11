"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusBadge, type StatusBadgeProps } from "@/design-system/components/badges";
import { cn } from "@/lib/utils";
import type { UserRole, UserStatus } from "@/types/admin";
import { ROLE_LABEL, STATUS_LABEL, initials } from "../utils/user-format";

const ROLE_VARIANT: Record<UserRole, NonNullable<StatusBadgeProps["variant"]>> = {
  CUSTOMER: "customer",
  ADMIN: "admin",
  SUPER_ADMIN: "superAdmin",
};

export function RoleBadge({ role, className }: { role: UserRole; className?: string }) {
  return (
    <StatusBadge variant={ROLE_VARIANT[role]} dot={false} className={cn("whitespace-nowrap", className)}>
      {ROLE_LABEL[role]}
    </StatusBadge>
  );
}

export function UserStatusBadge({ status, className }: { status: UserStatus; className?: string }) {
  return (
    <StatusBadge
      variant={status === "ACTIVE" ? "active" : "suspended"}
      className={cn("whitespace-nowrap", className)}
    >
      {STATUS_LABEL[status]}
    </StatusBadge>
  );
}

export function UserAvatar({
  name,
  avatarUrl,
  size = "default",
  className,
}: {
  name: string;
  avatarUrl?: string | null;
  size?: "default" | "sm" | "lg";
  className?: string;
}) {
  return (
    <Avatar size={size} className={className}>
      {avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null}
      <AvatarFallback className="bg-gradient-to-br from-primary/15 to-[#8B5CF6]/15 font-bold text-primary">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export function YouBadge() {
  return (
    <span className="rounded-full bg-[#8B5CF6]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#6D28D9] dark:text-[#C4B5FD]">
      You
    </span>
  );
}

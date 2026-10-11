"use client";

import { useCan } from "@/components/shared/can";
import { useAuthStore } from "@/stores/auth.store";
import type { UserRole } from "@/types/admin";
import { resolvePermissionsMode } from "../utils/permission-mode";
import { FullAccessCard } from "./full-access-card";
import { PermissionsPanel } from "./permissions-panel";

/** Permissions block on /users/[id]; renders nothing for customers. */
export function PermissionsSection({ user }: { user: { id: string; fullName: string; role: UserRole } }) {
  const viewerId = useAuthStore((state) => state.user?.id);
  const canManageAdmins = useCan("users.manage_admins");
  const mode = resolvePermissionsMode({ targetRole: user.role, targetId: user.id, viewerId, canManageAdmins });

  if (!mode) return null;
  if (mode.kind === "fullAccess") return <FullAccessCard />;

  return (
    <PermissionsPanel
      key={user.id}
      userId={user.id}
      fullName={user.fullName}
      editable={mode.kind === "editable"}
      readOnlyReason={mode.kind === "readOnly" ? mode.reason : undefined}
    />
  );
}

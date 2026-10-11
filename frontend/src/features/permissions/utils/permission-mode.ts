import type { UserRole } from "@/types/admin";
import type { PermissionsMode } from "../types/permission.types";

/**
 * Decides what the UI offers; the backend still authorizes every save.
 * `canManageAdmins` comes from `useCan("users.manage_admins")` (SUPER_ADMIN only).
 */
export function resolvePermissionsMode({
  targetRole,
  targetId,
  viewerId,
  canManageAdmins,
}: {
  targetRole: UserRole;
  targetId: string;
  viewerId: string | undefined;
  canManageAdmins: boolean;
}): PermissionsMode | null {
  if (targetRole === "CUSTOMER") return null;
  if (targetRole === "SUPER_ADMIN") return { kind: "fullAccess" };
  if (targetId === viewerId) return { kind: "readOnly", reason: "You can't change your own permissions." };
  if (!canManageAdmins) return { kind: "readOnly", reason: "Only a super admin can change admin permissions." };
  return { kind: "editable" };
}

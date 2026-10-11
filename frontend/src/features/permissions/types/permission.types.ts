export type { AdminPermissionView, PermissionModuleGroup, PermissionSummary } from "@/types/admin";

export interface PermissionChanges {
  added: string[];
  removed: string[];
}

/** How the permissions section renders for the viewed account. */
export type PermissionsMode =
  | { kind: "fullAccess" }
  | { kind: "editable" }
  | { kind: "readOnly"; reason: string };

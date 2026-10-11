import type { UserRole, UserStatus } from '../../generated/prisma/enums.js';

export interface PermissionSummary {
  code: string;
  name: string;
  description: string | null;
}

export interface PermissionModuleGroup {
  module: string;
  code: string;
  description: string | null;
  permissions: PermissionSummary[];
}

export interface AdminPermissionView {
  userId: string;
  role: UserRole;
  /** True for SUPER_ADMIN, who is not stored in admin_permissions. */
  fullAccess: boolean;
  /** Opaque token of the assigned set, sent back as `expectedVersion` when saving. */
  version: string;
  permissions: Array<PermissionSummary & { module: string }>;
}

/** Effective permissions of the signed-in admin, as plain codes for UI checks. */
export interface MyPermissionsView {
  userId: string;
  role: UserRole;
  fullAccess: boolean;
  version: string;
  permissions: string[];
}

export interface CreatedAdmin {
  id: string;
  fullName: string;
  email: string | null;
  phoneE164: string;
  role: UserRole;
  status: UserStatus;
  permissions: PermissionSummary[];
}

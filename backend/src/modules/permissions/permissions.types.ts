import type { UserRole, UserStatus } from '../../generated/prisma/enums.js';

export interface PermissionSummary {
  code: string;
  name: string;
  description: string | null;
}

export interface PermissionModuleGroup {
  module: string;
  code: string;
  permissions: PermissionSummary[];
}

export interface AdminPermissionView {
  userId: string;
  role: UserRole;
  /** True for SUPER_ADMIN, who is not stored in admin_permissions. */
  fullAccess: boolean;
  permissions: Array<PermissionSummary & { module: string }>;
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

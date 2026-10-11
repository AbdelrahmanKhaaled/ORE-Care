import { createHash } from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { hashPassword } from '../../common/utils/password.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { normalizePhone } from '../auth/auth.validation.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { AdminActor } from '../admin/admin.types.js';
import type { PermissionsRepository, PermissionRecord } from './permissions.repository.js';
import type {
  AdminPermissionView,
  CreatedAdmin,
  MyPermissionsView,
  PermissionModuleGroup,
  PermissionSummary,
} from './permissions.types.js';
import type { CreateAdminBodyInput, UpdateAdminPermissionsBodyInput } from './permissions.validation.js';

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

function toSummary(permission: PermissionRecord): PermissionSummary {
  return { code: permission.code, name: permission.name, description: permission.description };
}

const FULL_ACCESS_VERSION = 'full-access';

/** Stable token for a permission set, independent of order. */
export function permissionsVersion(codes: readonly string[]): string {
  return createHash('sha256').update([...codes].sort().join(',')).digest('hex').slice(0, 16);
}

export class PermissionsService {
  constructor(
    private readonly permissionsRepository: PermissionsRepository,
    private readonly auditService: AuditService,
  ) {}

  async listCatalog(): Promise<PermissionModuleGroup[]> {
    const modules = await this.permissionsRepository.listCatalog();
    return modules.map((module) => ({
      module: module.name,
      code: module.code,
      description: module.description,
      permissions: module.permissions.map(toSummary),
    }));
  }

  async getAdminPermissions(userId: string): Promise<AdminPermissionView> {
    const account = await this.requireAccount(userId);
    if (account.role === UserRole.SUPER_ADMIN) {
      return { userId: account.id, role: account.role, fullAccess: true, version: FULL_ACCESS_VERSION, permissions: [] };
    }

    const assigned = await this.permissionsRepository.listAssigned(userId);
    return {
      userId: account.id,
      role: account.role,
      fullAccess: false,
      version: permissionsVersion(assigned.map((permission) => permission.code)),
      permissions: assigned.map((permission) => ({
        code: permission.code,
        name: permission.name,
        description: permission.description,
        module: permission.moduleName,
      })),
    };
  }

  /** Reads the role from the database, not the token, so a demoted account sees no access. */
  async getMyPermissions(actor: AdminActor): Promise<MyPermissionsView> {
    const view = await this.getAdminPermissions(actor.id);
    return {
      userId: view.userId,
      role: view.role,
      fullAccess: view.fullAccess,
      version: view.version,
      permissions: view.permissions.map((permission) => permission.code),
    };
  }

  async createAdmin(
    actor: AdminActor,
    input: CreateAdminBodyInput,
    audit: AuditActorContext,
  ): Promise<CreatedAdmin> {
    this.assertSuperAdmin(actor);

    const email = input.email.toLowerCase();
    const phone = this.parsePhone(input.phone);
    const role = input.role ?? UserRole.ADMIN;
    const permissions = role === UserRole.SUPER_ADMIN ? [] : await this.resolvePermissions(input.permissions ?? []);

    const existing = await this.permissionsRepository.findByEmailOrPhone(email, phone.phoneE164);
    if (existing) {
      throw AppError.conflict('An account with this email or phone already exists');
    }

    const passwordHash = await hashPassword(input.password);

    let account;
    try {
      account = await this.permissionsRepository.createAdmin({
        id: generateUuidV7(),
        fullName: input.fullName,
        email,
        passwordHash,
        phoneCountryCode: phone.countryCode,
        phoneNumber: phone.nationalNumber,
        phoneE164: phone.phoneE164,
        role,
        permissionIds: permissions.map((permission) => permission.id),
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('An account with this email or phone already exists');
      }
      throw error;
    }

    const summaries = permissions.map(toSummary);
    await this.auditService.log({
      ...audit,
      action: 'ADMIN_CREATED',
      module: 'USERS',
      entityType: 'User',
      entityId: account.id,
      newValue: {
        fullName: account.fullName,
        email: account.email,
        phoneE164: account.phoneE164,
        role: account.role,
        permissions: summaries.map((permission) => permission.code),
      },
    });

    return {
      id: account.id,
      fullName: account.fullName,
      email: account.email,
      phoneE164: account.phoneE164,
      role: account.role,
      status: account.status,
      permissions: summaries,
    };
  }

  async updateAdminPermissions(
    actor: AdminActor,
    userId: string,
    input: UpdateAdminPermissionsBodyInput,
    audit: AuditActorContext,
  ): Promise<AdminPermissionView> {
    this.assertSuperAdmin(actor);
    if (actor.id === userId) {
      throw AppError.forbidden('You cannot change your own permissions');
    }

    const account = await this.requireAccount(userId);
    if (account.role !== UserRole.ADMIN) {
      throw AppError.forbidden('Permissions can only be assigned to ADMIN accounts');
    }

    const permissions = await this.resolvePermissions(input.permissions);
    const previousCodes = await this.permissionsRepository.replacePermissions(
      userId,
      permissions.map((permission) => permission.id),
      (currentCodes) => {
        if (input.expectedVersion && input.expectedVersion !== permissionsVersion(currentCodes)) {
          throw AppError.conflict('These permissions were changed by someone else. Reload them and try again.');
        }
      },
    );
    const nextCodes = permissions.map((permission) => permission.code).sort();

    await this.auditService.log({
      ...audit,
      action: 'ADMIN_PERMISSION_UPDATED',
      module: 'USERS',
      entityType: 'User',
      entityId: userId,
      oldValue: { permissions: previousCodes },
      newValue: { permissions: nextCodes },
    });

    return this.getAdminPermissions(userId);
  }

  private parsePhone(raw: string) {
    try {
      return normalizePhone(raw);
    } catch (error) {
      if (error instanceof AppError) {
        throw AppError.validation([{ location: 'body', path: 'phone', message: error.message }]);
      }
      throw error;
    }
  }

  private assertSuperAdmin(actor: AdminActor): void {
    if (actor.role !== UserRole.SUPER_ADMIN) {
      throw AppError.forbidden('Only a super admin can manage administrator accounts');
    }
  }

  private async requireAccount(userId: string) {
    const account = await this.permissionsRepository.findAccount(userId);
    if (!account || account.deletedAt) {
      throw AppError.notFound('User not found');
    }
    return account;
  }

  private async resolvePermissions(codes: string[]): Promise<PermissionRecord[]> {
    const found = await this.permissionsRepository.findByCodes(codes);
    const known = new Set(found.map((permission) => permission.code));
    const unknown = codes.filter((code) => !known.has(code));
    if (unknown.length > 0) {
      throw AppError.unprocessableEntity('Unknown permission codes', { unknown });
    }
    return found;
  }
}

import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { UserRole } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

const permissionSummarySelect = {
  id: true,
  code: true,
  name: true,
  description: true,
} satisfies Prisma.PermissionSelect;

export interface PermissionRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface AssignedPermissionRecord extends PermissionRecord {
  moduleName: string;
}

export interface AdminAccountRecord {
  id: string;
  fullName: string;
  email: string | null;
  phoneE164: string;
  role: UserRole;
  status: 'ACTIVE' | 'SUSPENDED';
  deletedAt: Date | null;
}

const adminAccountSelect = {
  id: true,
  fullName: true,
  email: true,
  phoneE164: true,
  role: true,
  status: true,
  deletedAt: true,
} satisfies Prisma.UserSelect;

export class PermissionsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async adminHasPermission(userId: string, permissionCode: string): Promise<boolean> {
    const row = await this.prisma.adminPermission.findFirst({
      where: { userId, permission: { code: permissionCode } },
      select: { id: true },
    });
    return row != null;
  }

  async listCatalog(): Promise<
    Array<{
      name: string;
      code: string;
      permissions: PermissionRecord[];
    }>
  > {
    return this.prisma.permissionModule.findMany({
      orderBy: { sortOrder: 'asc' },
      select: {
        name: true,
        code: true,
        permissions: {
          orderBy: { code: 'asc' },
          select: permissionSummarySelect,
        },
      },
    });
  }

  /** Resolves client-supplied codes. Unknown codes are absent from the result. */
  async findByCodes(codes: string[]): Promise<PermissionRecord[]> {
    if (codes.length === 0) return [];
    return this.prisma.permission.findMany({
      where: { code: { in: codes } },
      select: permissionSummarySelect,
    });
  }

  async findAccount(userId: string): Promise<AdminAccountRecord | null> {
    return this.prisma.user.findUnique({ where: { id: userId }, select: adminAccountSelect });
  }

  async findByEmailOrPhone(email: string, phoneE164: string): Promise<{ id: string } | null> {
    return this.prisma.user.findFirst({
      where: { deletedAt: null, OR: [{ email }, { phoneE164 }] },
      select: { id: true },
    });
  }

  async listAssigned(userId: string): Promise<AssignedPermissionRecord[]> {
    const rows = await this.prisma.adminPermission.findMany({
      where: { userId },
      orderBy: { permission: { code: 'asc' } },
      select: {
        permission: {
          select: {
            ...permissionSummarySelect,
            module: { select: { name: true } },
          },
        },
      },
    });
    return rows.map((row) => ({
      id: row.permission.id,
      code: row.permission.code,
      name: row.permission.name,
      description: row.permission.description,
      moduleName: row.permission.module.name,
    }));
  }

  async createAdmin(input: {
    id: string;
    fullName: string;
    email: string;
    passwordHash: string;
    phoneCountryCode: string;
    phoneNumber: string;
    phoneE164: string;
    permissionIds: string[];
  }): Promise<AdminAccountRecord> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          id: input.id,
          fullName: input.fullName,
          email: input.email,
          passwordHash: input.passwordHash,
          phoneCountryCode: input.phoneCountryCode,
          phoneNumber: input.phoneNumber,
          phoneE164: input.phoneE164,
          role: 'ADMIN',
          status: 'ACTIVE',
          phoneVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
        },
        select: adminAccountSelect,
      });

      if (input.permissionIds.length > 0) {
        await tx.adminPermission.createMany({
          data: input.permissionIds.map((permissionId) => ({
            id: generateUuidV7(),
            userId: user.id,
            permissionId,
          })),
        });
      }

      return user;
    });
  }

  /** Replaces the full permission set and returns the previous codes. */
  async replacePermissions(userId: string, permissionIds: string[]): Promise<string[]> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.adminPermission.findMany({
        where: { userId },
        select: { permission: { select: { code: true } } },
      });
      await tx.adminPermission.deleteMany({ where: { userId } });
      if (permissionIds.length > 0) {
        await tx.adminPermission.createMany({
          data: permissionIds.map((permissionId) => ({
            id: generateUuidV7(),
            userId,
            permissionId,
          })),
        });
      }
      return current.map((row) => row.permission.code).sort();
    });
  }
}

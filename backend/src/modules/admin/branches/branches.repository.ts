import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';

const branchSelect = {
  id: true,
  erpExternalId: true,
  code: true,
  name: true,
  nameAr: true,
  nameEn: true,
  isDefault: true,
  addressLine: true,
  district: true,
  city: true,
  phone: true,
  latitude: true,
  longitude: true,
  isActive: true,
  erpSyncedAt: true,
} satisfies Prisma.BranchSelect;

export type AdminBranchRecord = Prisma.BranchGetPayload<{ select: typeof branchSelect }>;

/** Branches are owned by INBUCO and written only by the synchronisation; the admin only reads them. */
export class AdminBranchesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** All non-deleted branches (active and inactive), default branch first. */
  async listBranches(): Promise<AdminBranchRecord[]> {
    return this.prisma.branch.findMany({
      where: { deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: branchSelect,
    });
  }
}

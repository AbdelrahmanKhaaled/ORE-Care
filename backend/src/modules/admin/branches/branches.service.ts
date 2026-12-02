import type { AdminBranchResponse } from '../admin.types.js';
import { toNullableNumber } from '../admin.utils.js';
import type { AdminBranchesRepository, AdminBranchRecord } from './branches.repository.js';

export class AdminBranchesService {
  constructor(private readonly branchesRepository: AdminBranchesRepository) {}

  async listBranches(): Promise<AdminBranchResponse[]> {
    const branches = await this.branchesRepository.listBranches();
    return branches.map(toBranchResponse);
  }
}

function toBranchResponse(branch: AdminBranchRecord): AdminBranchResponse {
  return {
    id: branch.id,
    erpExternalId: branch.erpExternalId,
    code: branch.code,
    name: branch.name,
    nameAr: branch.nameAr,
    nameEn: branch.nameEn,
    isDefault: branch.isDefault,
    address: branch.addressLine,
    district: branch.district,
    city: branch.city,
    phone: branch.phone,
    latitude: toNullableNumber(branch.latitude),
    longitude: toNullableNumber(branch.longitude),
    isActive: branch.isActive,
    erpSyncedAt: branch.erpSyncedAt,
  };
}

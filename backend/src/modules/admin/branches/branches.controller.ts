import type { Request, Response } from 'express';

import { sendSuccess } from '../../../common/utils/response.js';
import type { AdminBranchesService } from './branches.service.js';

export class AdminBranchesController {
  constructor(private readonly branchesService: AdminBranchesService) {}

  /**
   * GET /api/admin/branches
   */
  list = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.branchesService.listBranches();
    sendSuccess(res, result, 'Branches retrieved successfully', 200);
  };
}

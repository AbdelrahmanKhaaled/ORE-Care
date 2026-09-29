import type { Request, Response } from 'express';

import { sendSuccess } from '../../../common/utils/response.js';
import type { DashboardService } from './dashboard.service.js';

export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  /**
   * GET /api/admin/dashboard
   */
  getDashboard = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.dashboardService.getDashboard();
    sendSuccess(res, result, 'Dashboard retrieved successfully', 200);
  };
}

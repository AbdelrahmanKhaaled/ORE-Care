import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import type { AnalyticsQueryInput } from '../admin.validation.js';
import type { AnalyticsService } from './analytics.service.js';

export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  /**
   * GET /api/admin/analytics
   */
  getAnalytics = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AnalyticsQueryInput>(req, 'query');
    const result = await this.analyticsService.getAnalytics(query);
    sendSuccess(res, result, 'Analytics retrieved successfully', 200);
  };
}

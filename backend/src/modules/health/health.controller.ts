import type { Request, Response } from 'express';

import { getValidated } from '@/common/middlewares/validate-request.middleware.js';
import { sendSuccess } from '@/common/utils/api-response.js';

import type { HealthService } from './health.service.js';
import type { HealthQuery } from './health.validation.js';

export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  getHealth = async (req: Request, res: Response): Promise<void> => {
    const { checks } = getValidated<HealthQuery>(req, 'query');
    const report = await this.healthService.getHealth(checks);
    sendSuccess(res, report);
  };

  getReadiness = async (_req: Request, res: Response): Promise<void> => {
    const report = await this.healthService.getReadiness();
    sendSuccess(res, report);
  };
}

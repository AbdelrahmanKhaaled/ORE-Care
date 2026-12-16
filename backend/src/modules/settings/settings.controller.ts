import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { UpdateShippingSettingsBodyInput } from './settings.validation.js';
import type { ShippingSettingsService } from './shipping-settings.service.js';

export class AdminSettingsController {
  constructor(private readonly shippingSettings: ShippingSettingsService) {}

  getShipping = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.shippingSettings.getSettings(), 'Shipping settings retrieved successfully', 200);
  };

  updateShipping = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<UpdateShippingSettingsBodyInput>(req, 'body');
    const result = await this.shippingSettings.updateSettings(body, auditContextFromRequest(req));
    sendSuccess(res, result, 'Shipping settings updated successfully', 200);
  };
}

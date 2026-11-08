import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import type { AbandonedCartListQueryInput, IdParamInput } from '../admin.validation.js';
import type { AdminCartsService } from './carts.service.js';

export class AdminCartsController {
  constructor(private readonly cartsService: AdminCartsService) {}

  listAbandoned = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AbandonedCartListQueryInput>(req, 'query');
    const result = await this.cartsService.listAbandoned(query);
    sendSuccess(res, result, 'Abandoned carts retrieved successfully', 200);
  };

  getAbandoned = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.cartsService.getAbandoned(id);
    sendSuccess(res, result, 'Abandoned cart retrieved successfully', 200);
  };
}

import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import type {
  InventoryListQueryInput,
  MovementListQueryInput,
  ProductIdParamInput,
} from '../admin.validation.js';
import type { AdminInventoryService } from './inventory.service.js';

export class AdminInventoryController {
  constructor(private readonly inventoryService: AdminInventoryService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<InventoryListQueryInput>(req, 'query');
    const result = await this.inventoryService.listInventory(query);
    sendSuccess(res, result, 'Inventory retrieved successfully', 200);
  };

  getMovements = async (req: Request, res: Response): Promise<void> => {
    const { productId } = getValidated<ProductIdParamInput>(req, 'params');
    const query = getValidated<MovementListQueryInput>(req, 'query');
    const result = await this.inventoryService.getMovements(productId, query);
    sendSuccess(res, result, 'Inventory movements retrieved successfully', 200);
  };
}

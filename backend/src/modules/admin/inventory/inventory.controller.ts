import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requireActor, requestAudit } from '../admin.utils.js';
import type {
  InventoryListQueryInput,
  MovementListQueryInput,
  StockAdjustmentBodyInput,
  VariantIdParamInput,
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
    const { variantId } = getValidated<VariantIdParamInput>(req, 'params');
    const query = getValidated<MovementListQueryInput>(req, 'query');
    const result = await this.inventoryService.getMovements(variantId, query);
    sendSuccess(res, result, 'Inventory movements retrieved successfully', 200);
  };

  adjust = async (req: Request, res: Response): Promise<void> => {
    const { variantId } = getValidated<VariantIdParamInput>(req, 'params');
    const body = getValidated<StockAdjustmentBodyInput>(req, 'body');
    const result = await this.inventoryService.adjustStock(requireActor(req), variantId, body, requestAudit(req));
    sendSuccess(res, result, 'Stock adjusted successfully', 200);
  };
}

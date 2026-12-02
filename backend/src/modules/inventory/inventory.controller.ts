import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { InventoryService } from './inventory.service.js';
import type { MovementListQueryInput, ProductIdParamInput } from './inventory.validation.js';

export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  /**
   * Retrieves sellable stock of a product.
   * GET /api/inventory/products/:productId
   */
  getProductInventory = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<ProductIdParamInput>(req, 'params');
    const result = await this.inventoryService.getProductInventory(params.productId);
    sendSuccess(res, result, 'Inventory retrieved successfully', 200);
  };

  /**
   * Retrieves reservation movement history of a product.
   * GET /api/inventory/products/:productId/movements
   */
  getProductMovements = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<ProductIdParamInput>(req, 'params');
    const query = getValidated<MovementListQueryInput>(req, 'query');
    const result = await this.inventoryService.getProductMovements(params.productId, query);
    sendSuccess(res, result, 'Inventory movements retrieved successfully', 200);
  };
}

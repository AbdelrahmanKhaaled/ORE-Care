import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import { stockAdjustmentAuditEntry } from './inventory.audit.js';
import type { InventoryService } from './inventory.service.js';
import type {
  MovementListQueryInput,
  StockAdjustmentBodyInput,
  VariantIdParamInput,
} from './inventory.validation.js';

export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Retrieves stock availability of a product variant.
   * GET /api/inventory/variants/:variantId
   */
  getVariantInventory = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<VariantIdParamInput>(req, 'params');
    const result = await this.inventoryService.getVariantInventory(params.variantId);
    sendSuccess(res, result, 'Inventory retrieved successfully', 200);
  };

  /**
   * Applies a manual stock adjustment performed by an admin.
   * PATCH /api/inventory/variants/:variantId/adjust
   */
  adjustStock = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }

    const params = getValidated<VariantIdParamInput>(req, 'params');
    const body = getValidated<StockAdjustmentBodyInput>(req, 'body');
    const result = await this.inventoryService.adjustStock(params.variantId, body, req.user.id);
    await this.auditService.log({
      ...auditContextFromRequest(req),
      ...stockAdjustmentAuditEntry(params.variantId, result),
    });
    sendSuccess(res, result, 'Stock adjusted successfully', 200);
  };

  /**
   * Retrieves movement history of a product variant.
   * GET /api/inventory/variants/:variantId/movements
   */
  getVariantMovements = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<VariantIdParamInput>(req, 'params');
    const query = getValidated<MovementListQueryInput>(req, 'query');
    const result = await this.inventoryService.getVariantMovements(params.variantId, query);
    sendSuccess(res, result, 'Inventory movements retrieved successfully', 200);
  };
}

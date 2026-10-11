import { Router, type RequestHandler } from 'express';

import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { InventoryController } from './inventory.controller.js';
import {
  movementListQuerySchema,
  stockAdjustmentSchema,
  variantIdParamSchema,
} from './inventory.validation.js';

export function createInventoryRoutes(
  controller: InventoryController,
  authMiddleware: RequestHandler,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN', 'SUPER_ADMIN');

  // Enforce authentication on all inventory routes
  router.use(authMiddleware);

  /**
   * @openapi
   * /inventory/variants/{variantId}:
   *   get:
   *     summary: Get stock availability of a product variant
   *     tags: [Inventory]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: variantId
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Variant inventory retrieved
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Variant not found or inactive
   *       422:
   *         description: Invalid variant ID
   */
  router.get(
    '/variants/:variantId',
    validate({ params: variantIdParamSchema }),
    controller.getVariantInventory,
  );

  /**
   * @openapi
   * /inventory/variants/{variantId}/adjust:
   *   patch:
   *     summary: Manually adjust stock of a product variant (admin only)
   *     tags: [Inventory]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: variantId
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [quantity, movementType]
   *             properties:
   *               quantity:
   *                 type: integer
   *                 description: Positive for RESTOCK/RETURN, signed non-zero delta for ADJUSTMENT
   *               movementType:
   *                 type: string
   *                 enum: [RESTOCK, ADJUSTMENT, RETURN]
   *               note:
   *                 type: string
   *                 maxLength: 255
   *     responses:
   *       200:
   *         description: Stock adjusted and movement recorded
   *       400:
   *         description: Resulting stock would be negative or variant inactive
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - admin role required
   *       404:
   *         description: Variant not found
   *       409:
   *         description: Concurrent inventory modification
   *       422:
   *         description: Validation error
   */
  router.patch(
    '/variants/:variantId/adjust',
    requireAdmin,
    permit(PermissionCode.INVENTORY_ADJUST),
    validate({ params: variantIdParamSchema, body: stockAdjustmentSchema }),
    controller.adjustStock,
  );

  /**
   * @openapi
   * /inventory/variants/{variantId}/movements:
   *   get:
   *     summary: Get stock movement history of a product variant (admin only)
   *     tags: [Inventory]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: variantId
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *       - in: query
   *         name: page
   *         schema:
   *           type: integer
   *           default: 1
   *       - in: query
   *         name: limit
   *         schema:
   *           type: integer
   *           default: 20
   *           maximum: 100
   *     responses:
   *       200:
   *         description: Paginated movement history
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - admin role required
   *       404:
   *         description: Variant not found
   */
  router.get(
    '/variants/:variantId/movements',
    requireAdmin,
    permit(PermissionCode.INVENTORY_VIEW),
    validate({ params: variantIdParamSchema, query: movementListQuerySchema }),
    controller.getVariantMovements,
  );

  return router;
}

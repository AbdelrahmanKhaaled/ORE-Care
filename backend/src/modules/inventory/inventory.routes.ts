import { Router, type RequestHandler } from 'express';

import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { InventoryController } from './inventory.controller.js';
import { movementListQuerySchema, productIdParamSchema } from './inventory.validation.js';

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
   * /inventory/products/{productId}:
   *   get:
   *     summary: Get sellable stock of a product (ERP stock minus local reservations)
   *     tags: [Inventory]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: productId
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Product inventory retrieved
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Product not found or not active
   *       422:
   *         description: Invalid product ID
   */
  router.get('/products/:productId', validate({ params: productIdParamSchema }), controller.getProductInventory);

  /**
   * @openapi
   * /inventory/products/{productId}/movements:
   *   get:
   *     summary: Get reservation movement history of a product (admin only)
   *     tags: [Inventory]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: productId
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
   *         description: Product not found
   */
  router.get(
    '/products/:productId/movements',
    requireAdmin,
    permit(PermissionCode.INVENTORY_VIEW),
    validate({ params: productIdParamSchema, query: movementListQuerySchema }),
    controller.getProductMovements,
  );

  return router;
}

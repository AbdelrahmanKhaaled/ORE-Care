import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { OrdersController } from './orders.controller.js';
import {
  adminOrderListQuerySchema,
  createOrderSchema,
  orderIdParamSchema,
  orderListQuerySchema,
  updateOrderStatusSchema,
} from './orders.validation.js';

export function createOrdersRoutes(
  controller: OrdersController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN', 'SUPER_ADMIN');

  // Enforce authentication on all order routes
  router.use(authMiddleware);

  // ---- Admin (registered before /:id so "admin" is never parsed as an order ID) ----

  /**
   * @openapi
   * /orders/admin/all:
   *   get:
   *     summary: List all orders (admin only)
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 20, maximum: 100 }
   *       - in: query
   *         name: status
   *         schema:
   *           type: string
   *           enum: [PENDING, CONFIRMED, PREPARING, READY_FOR_PICKUP, OUT_FOR_DELIVERY, DELIVERED, PICKED_UP, CANCELLED]
   *     responses:
   *       200:
   *         description: Paginated orders
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - admin role required
   */
  router.get(
    '/admin/all',
    requireAdmin,
    validate({ query: adminOrderListQuerySchema }),
    controller.getAllOrders,
  );

  /**
   * @openapi
   * /orders/{id}/confirm:
   *   patch:
   *     summary: Confirm a PENDING order and deduct inventory (admin only)
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Order confirmed; SALE inventory movements created
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - admin role required
   *       404:
   *         description: Order not found
   *       409:
   *         description: Order not PENDING or insufficient stock
   */
  router.patch(
    '/:id/confirm',
    requireAdmin,
    validate({ params: orderIdParamSchema }),
    controller.confirmOrder,
  );

  /**
   * @openapi
   * /orders/{id}/status:
   *   patch:
   *     summary: Advance order status (admin only)
   *     description: "Allowed transitions: CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. DELIVERED marks the COD payment as PAID."
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [status]
   *             properties:
   *               status:
   *                 type: string
   *                 enum: [PREPARING, OUT_FOR_DELIVERY, DELIVERED]
   *               note:
   *                 type: string
   *                 maxLength: 255
   *     responses:
   *       200:
   *         description: Status updated
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - admin role required
   *       404:
   *         description: Order not found
   *       409:
   *         description: Invalid status transition
   *       422:
   *         description: Validation error
   */
  router.patch(
    '/:id/status',
    requireAdmin,
    validate({ params: orderIdParamSchema, body: updateOrderStatusSchema }),
    controller.updateOrderStatus,
  );

  // ---- Customer ----

  /**
   * @openapi
   * /orders:
   *   post:
   *     summary: Place a cash-on-delivery order from the current cart
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [addressId]
   *             properties:
   *               addressId:
   *                 type: string
   *                 format: uuid
   *               notes:
   *                 type: string
   *                 maxLength: 500
   *     responses:
   *       201:
   *         description: Order created with status PENDING
   *       400:
   *         description: Cart empty or address not deliverable
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Address not found
   *       409:
   *         description: Cart items unavailable or insufficient stock
   *       422:
   *         description: Validation error
   */
  router.post('/', validate({ body: createOrderSchema }), controller.createOrder);

  /**
   * @openapi
   * /orders:
   *   get:
   *     summary: List the current user's orders
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 20, maximum: 100 }
   *     responses:
   *       200:
   *         description: Paginated orders
   *       401:
   *         description: Unauthorized
   */
  router.get('/', validate({ query: orderListQuerySchema }), controller.getMyOrders);

  /**
   * @openapi
   * /orders/{id}:
   *   get:
   *     summary: Get order details (own orders; admins can view any order)
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Order details
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Order not found
   */
  router.get('/:id', validate({ params: orderIdParamSchema }), controller.getOrderDetails);

  /**
   * @openapi
   * /orders/{id}:
   *   delete:
   *     summary: Cancel the current user's PENDING order
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Order cancelled
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Order not found
   *       409:
   *         description: Order is not PENDING
   */
  router.delete('/:id', validate({ params: orderIdParamSchema }), controller.cancelOrder);

  return router;
}

import { Router, type RequestHandler } from 'express';

import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { OrdersController } from './orders.controller.js';
import {
  adminOrderListQuerySchema,
  createOrderReviewSchema,
  createOrderSchema,
  orderIdParamSchema,
  orderListQuerySchema,
  pickupConfigurationSchema,
  cancelOrderSchema,
  confirmOrderSchema,
  updateOrderStatusSchema,
} from './orders.validation.js';

export function createOrdersRoutes(
  controller: OrdersController,
  authMiddleware: RequestHandler,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();
  const requireAdmin = requireRole('ADMIN', 'SUPER_ADMIN');
  /** Customers are limited to their own orders by the service; staff may read any order only with the permission. */
  const permitStaff = (permissionCode: string): RequestHandler => {
    const guard = permit(permissionCode);
    return (req, res, next) => (req.user?.role === 'CUSTOMER' ? next() : guard(req, res, next));
  };

  // Enforce authentication on all order routes
  router.use(authMiddleware);

  router.get('/admin/pickup-branches', requireAdmin, permit(PermissionCode.ORDERS_VIEW), controller.listPickupBranches);
  router.put('/:id/pickup', requireAdmin, permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: pickupConfigurationSchema }), controller.configurePickup);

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
    permit(PermissionCode.ORDERS_VIEW),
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
   *     requestBody:
   *       required: false
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               note:
   *                 type: string
   *                 maxLength: 255
   *                 description: Optional customer-facing note, stored with the CONFIRMED history entry and sent in the confirmation notification
   *     responses:
   *       200:
   *         description: Order confirmed and submitted to INBUCO. It stays CONFIRMED until INBUCO approves it (order.confirmed webhook) and an administrator moves it to PREPARING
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
    permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: confirmOrderSchema }),
    controller.confirmOrder,
  );

  /**
   * @openapi
   * /orders/{id}/status:
   *   patch:
   *     summary: Advance order status (admin only)
   *     description: "Allowed transitions: CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED (pickup: CONFIRMED → PREPARING → READY_FOR_PICKUP → PICKED_UP). CONFIRMED → PREPARING (delivery and pickup) is refused with 409 `details.reason: ERP_ORDER_APPROVAL_REQUIRED` until INBUCO ERP has approved the order (webhook order.confirmed, see `erpApproval` on the order); ERP approval never moves the order by itself. `note` is shown to the customer in tracking and in the notification of this transition. DELIVERED marks the COD payment as PAID and credits the customer's loyalty points (once per order)."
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
    permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: updateOrderStatusSchema }),
    controller.updateOrderStatus,
  );

  // ---- Customer ----

  /**
   * @openapi
   * /orders:
   *   post:
   *     summary: Place a cash-on-delivery order from the current cart
   *     description: >
   *       Send `Idempotency-Key: <UUID>` (one new UUID per logical order attempt) to make retries safe. The same key with
   *       the same payload returns the already-created order (response header `Idempotency-Replayed: true`) and creates
   *       nothing; the same key with a different payload is 409 `IDEMPOTENCY_KEY_CONFLICT`. Keys are scoped to the
   *       signed-in customer. The header is optional unless ORDER_IDEMPOTENCY_REQUIRED=true (then missing = 422).
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: header
   *         name: Idempotency-Key
   *         required: false
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               fulfillmentType:
   *                 type: string
   *                 enum: [DELIVERY, PICKUP]
   *                 default: DELIVERY
   *                 description: PICKUP orders send no addressId and have a delivery fee of 0
   *               addressId:
   *                 type: string
   *                 format: uuid
   *                 description: Required for DELIVERY, refused for PICKUP
   *               notes:
   *                 type: string
   *                 maxLength: 500
   *               loyaltyPoints:
   *                 type: integer
   *                 minimum: 0
   *                 description: Points to spend (10 points = 1 SAR). Spent atomically with the order.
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
   *         description: Cart items unavailable, insufficient stock, loyalty points unavailable (LOYALTY_POINTS_UNAVAILABLE / INSUFFICIENT_LOYALTY_POINTS), or Idempotency-Key reused with a different payload (IDEMPOTENCY_KEY_CONFLICT)
   *       422:
   *         description: Validation error (including a malformed or, when required, missing Idempotency-Key)
   */
  router.post('/', validate({ body: createOrderSchema }), controller.createOrder);

  /**
   * @openapi
   * /orders/preview:
   *   post:
   *     summary: Price the current cart for delivery or branch pickup without placing the order
   *     description: Applies the same cart and address checks as POST /orders and returns the totals and payment methods it would use.
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               fulfillmentType:
   *                 type: string
   *                 enum: [DELIVERY, PICKUP]
   *                 default: DELIVERY
   *                 description: PICKUP orders send no addressId and have a delivery fee of 0
   *               addressId:
   *                 type: string
   *                 format: uuid
   *                 description: Required for DELIVERY, refused for PICKUP
   *               loyaltyPoints:
   *                 type: integer
   *                 minimum: 0
   *                 description: Points to apply (10 points = 1 SAR); validated against the live balance
   *     responses:
   *       200:
   *         description: Priced lines, subtotal, discount, delivery fee, loyalty discount, total, loyalty quote (available, max redeemable, points to earn) and supported payment methods
   *       400:
   *         description: Cart empty or address not deliverable
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Address not found
   *       409:
   *         description: Cart items unavailable, insufficient stock, or more points than available/payable (LOYALTY_POINTS_UNAVAILABLE)
   *       422:
   *         description: Validation error
   */
  router.post('/preview', validate({ body: createOrderSchema }), controller.previewOrder);
  router.post('/:id/received', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema }), controller.confirmReceipt);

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
   *       - in: query
   *         name: scope
   *         description: "current = PENDING, CONFIRMED, PREPARING, READY_FOR_PICKUP, OUT_FOR_DELIVERY; past = DELIVERED, PICKED_UP, CANCELLED"
   *         schema: { type: string, enum: [current, past] }
   *     responses:
   *       200:
   *         description: Paginated orders, each with up to 3 item previews
   *       401:
   *         description: Unauthorized
   *       422:
   *         description: Validation error
   */
  router.get('/', validate({ query: orderListQuerySchema }), controller.getMyOrders);

  /**
   * @openapi
   * /orders/{id}:
   *   get:
   *     summary: Get order details (own orders; admins with ORDERS_VIEW can view any order)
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
   *       403:
   *         description: Forbidden - admin without ORDERS_VIEW
   *       404:
   *         description: Order not found
   */
  router.get(
    '/:id',
    permitStaff(PermissionCode.ORDERS_VIEW),
    validate({ params: orderIdParamSchema }),
    controller.getOrderDetails,
  );

  /**
   * @openapi
   * /orders/{id}/cancel:
   *   post:
   *     summary: Cancel the current user's order before it leaves the store (PENDING, CONFIRMED, PREPARING)
   *     description: >
   *       Policy 5.1: free cancellation before the order is handed over. Stock, loyalty points and coupon use are given
   *       back; nothing is refunded by this call (cash on delivery: nothing was collected). Optional `Idempotency-Key`
   *       header (UUID): a retry returns the cancelled order with `Idempotency-Replayed: true` and changes nothing.
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *       - { in: header, name: Idempotency-Key, required: false, schema: { type: string, format: uuid } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               reasonCode: { type: string, enum: [CUSTOMER_REQUEST] }
   *               reason: { type: string, maxLength: 255 }
   *     responses:
   *       200:
   *         description: Order cancelled
   *       404:
   *         description: Order not found (or not yours)
   *       409:
   *         description: Already cancelled, left the store, completed, changed concurrently, or Idempotency-Key reused with another payload
   *       422:
   *         description: Invalid body (unknown fields such as userId/status are rejected) or Idempotency-Key
   * /orders/{id}:
   *   delete:
   *     summary: Same cancellation as POST /orders/{id}/cancel, without a body (kept for existing clients)
   *     tags: [Orders]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Order cancelled
   *       404:
   *         description: Order not found
   *       409:
   *         description: Order cannot be cancelled
   */
  router.post('/:id/cancel', validate({ params: orderIdParamSchema, body: cancelOrderSchema }), controller.cancelOrder);
  router.delete('/:id', validate({ params: orderIdParamSchema }), controller.cancelOrder);

  /**
   * @openapi
   * /orders/{id}/review:
   *   post:
   *     summary: Rate the current user's delivered order (once per order)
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
   *             description: >
   *               Send `items` with one rating per product of the order (every product must be rated).
   *               Each becomes a verified review that replaces the customer's earlier review of that product.
   *               The older order-wide `rating` / `comment` form is still accepted and applies to every product.
   *             properties:
   *               items:
   *                 type: array
   *                 minItems: 1
   *                 maxItems: 50
   *                 items:
   *                   type: object
   *                   required: [productId, rating]
   *                   properties:
   *                     productId: { type: string, format: uuid }
   *                     rating: { type: integer, minimum: 1, maximum: 5 }
   *                     comment: { type: string, minLength: 3, maxLength: 2000 }
   *               rating: { type: integer, minimum: 1, maximum: 5 }
   *               comment: { type: string, minLength: 3, maxLength: 2000 }
   *     responses:
   *       201:
   *         description: Order rated; returns the order details with each item's review
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Order not found
   *       409:
   *         description: Order not delivered yet, or already rated
   *       422:
   *         description: Validation error, a product outside the order, or a product left unrated
   */
  router.post(
    '/:id/review',
    validate({ params: orderIdParamSchema, body: createOrderReviewSchema }),
    controller.createOrderReview,
  );

  /**
   * @openapi
   * /orders/{id}/reorder:
   *   post:
   *     summary: Add the products of one of the current user's orders to their cart again
   *     description: >
   *       Lines are added at today's prices, capped by stock; products no longer sold are skipped.
   *       Returns the cart, each line's outcome (ADDED, PARTIAL, OUT_OF_STOCK, UNAVAILABLE) with the
   *       price paid and today's price, and how many prices changed.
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
   *         description: Products added to the cart
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Order not found
   *       409:
   *         description: None of the order's products can be added right now
   */
  router.post('/:id/reorder', validate({ params: orderIdParamSchema }), controller.reorder);

  return router;
}

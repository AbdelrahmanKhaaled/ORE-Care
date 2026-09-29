import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { CartController } from './cart.controller.js';
import {
  addCartItemSchema,
  cartItemIdParamSchema,
  updateCartItemSchema,
} from './cart.validation.js';

export function createCartRoutes(
  controller: CartController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  // Enforce authentication on all cart routes
  router.use(authMiddleware);

  /**
   * @openapi
   * /cart:
   *   get:
   *     summary: Get the current user's cart (created automatically if missing)
   *     tags: [Cart]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Cart with items and summary
   *       401:
   *         description: Unauthorized
   */
  router.get('/', controller.getCart);

  /**
   * @openapi
   * /cart/items:
   *   post:
   *     summary: Add a product variant to the cart (increases quantity if already present)
   *     tags: [Cart]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [variantId, quantity]
   *             properties:
   *               variantId:
   *                 type: string
   *                 format: uuid
   *               quantity:
   *                 type: integer
   *                 minimum: 1
   *                 maximum: 99
   *     responses:
   *       200:
   *         description: Updated cart
   *       400:
   *         description: Per-item quantity limit exceeded
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Variant not found or not available
   *       409:
   *         description: Insufficient stock
   *       422:
   *         description: Validation error
   */
  router.post('/items', validate({ body: addCartItemSchema }), controller.addItem);

  /**
   * @openapi
   * /cart/clear:
   *   delete:
   *     summary: Remove all items from the current user's cart
   *     tags: [Cart]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Empty cart
   *       401:
   *         description: Unauthorized
   */
  router.delete('/clear', controller.clearCart);

  /**
   * @openapi
   * /cart/items/{id}:
   *   patch:
   *     summary: Update the quantity of a cart item (0 removes the item)
   *     tags: [Cart]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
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
   *             required: [quantity]
   *             properties:
   *               quantity:
   *                 type: integer
   *                 minimum: 0
   *                 maximum: 99
   *     responses:
   *       200:
   *         description: Updated cart
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Cart item not found in the user's cart, or variant no longer available
   *       409:
   *         description: Insufficient stock
   *       422:
   *         description: Validation error
   */
  router.patch(
    '/items/:id',
    validate({ params: cartItemIdParamSchema, body: updateCartItemSchema }),
    controller.updateItem,
  );

  /**
   * @openapi
   * /cart/items/{id}:
   *   delete:
   *     summary: Remove an item from the current user's cart
   *     tags: [Cart]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: Updated cart
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Cart item not found in the user's cart
   */
  router.delete(
    '/items/:id',
    validate({ params: cartItemIdParamSchema }),
    controller.removeItem,
  );

  return router;
}

import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { WishlistController } from './wishlist.controller.js';
import { addWishlistItemSchema, productIdParamSchema } from './wishlist.validation.js';

export function createWishlistRoutes(
  controller: WishlistController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  // Enforce authentication on all wishlist routes
  router.use(authMiddleware);

  /**
   * @openapi
   * /wishlist:
   *   get:
   *     summary: Get the current user's wishlist
   *     tags: [Wishlist]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Wishlist items with brand, image, pricing (minimum and compare-at), rating, purchasable sizes with stock status, and availability
   *       401:
   *         description: Unauthorized
   */
  router.get('/', controller.getWishlist);

  /**
   * @openapi
   * /wishlist/items:
   *   post:
   *     summary: Add a product to the current user's wishlist
   *     tags: [Wishlist]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [productId]
   *             properties:
   *               productId:
   *                 type: string
   *                 format: uuid
   *     responses:
   *       201:
   *         description: Product added; returns the updated wishlist
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Product not found or not ACTIVE
   *       409:
   *         description: Product already in wishlist
   *       422:
   *         description: Validation error
   */
  router.post('/items', validate({ body: addWishlistItemSchema }), controller.addItem);

  /**
   * @openapi
   * /wishlist/items/{productId}:
   *   delete:
   *     summary: Remove a product from the current user's wishlist
   *     tags: [Wishlist]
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
   *         description: Product removed; returns the updated wishlist
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Product is not in the user's wishlist
   *       422:
   *         description: Invalid product ID
   */
  router.delete(
    '/items/:productId',
    validate({ params: productIdParamSchema }),
    controller.removeItem,
  );

  return router;
}

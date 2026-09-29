import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { ReviewsController } from './reviews.controller.js';
import {
  createReviewSchema,
  ownReviewsQuerySchema,
  productIdParamSchema,
  productReviewsQuerySchema,
  reviewIdParamSchema,
  updateReviewSchema,
} from './reviews.validation.js';

/**
 * Customer review management, mounted at `/reviews`.
 */
export function createReviewsRoutes(
  controller: ReviewsController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  router.use(authMiddleware);

  /**
   * @openapi
   * /reviews/me:
   *   get:
   *     summary: List the current user's reviews
   *     tags: [Reviews]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 50, default: 10 }
   *     responses:
   *       200:
   *         description: Own reviews (including hidden ones)
   *       401:
   *         description: Unauthorized
   */
  router.get('/me', validate({ query: ownReviewsQuerySchema }), controller.getMyReviews);

  /**
   * @openapi
   * /reviews/products/{productId}:
   *   post:
   *     summary: Review a product from a delivered order
   *     tags: [Reviews]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: productId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [rating]
   *             properties:
   *               rating: { type: integer, minimum: 1, maximum: 5 }
   *               comment: { type: string, minLength: 3, maxLength: 2000 }
   *     responses:
   *       201:
   *         description: Review created
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Product not purchased in a delivered order
   *       404:
   *         description: Product not found
   *       409:
   *         description: Product already reviewed
   *       422:
   *         description: Validation error
   */
  router.post(
    '/products/:productId',
    validate({ params: productIdParamSchema, body: createReviewSchema }),
    controller.createReview,
  );

  /**
   * @openapi
   * /reviews/{id}:
   *   patch:
   *     summary: Update own review
   *     tags: [Reviews]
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
   *             properties:
   *               rating: { type: integer, minimum: 1, maximum: 5 }
   *               comment: { type: string, nullable: true, minLength: 3, maxLength: 2000 }
   *     responses:
   *       200:
   *         description: Review updated
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Review not found (or owned by another user)
   *       422:
   *         description: Validation error
   */
  router.patch(
    '/:id',
    validate({ params: reviewIdParamSchema, body: updateReviewSchema }),
    controller.updateReview,
  );

  /**
   * @openapi
   * /reviews/{id}:
   *   delete:
   *     summary: Delete own review
   *     tags: [Reviews]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Review deleted
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Review not found (or owned by another user)
   *       422:
   *         description: Invalid UUID
   */
  router.delete('/:id', validate({ params: reviewIdParamSchema }), controller.deleteReview);

  return router;
}

/**
 * Public product review endpoints, mounted at `/products`.
 */
export function createProductReviewsRoutes(controller: ReviewsController): Router {
  const router = Router();

  /**
   * @openapi
   * /products/{productId}/reviews:
   *   get:
   *     summary: List published reviews of a product
   *     tags: [Reviews]
   *     parameters:
   *       - in: path
   *         name: productId
   *         required: true
   *         schema: { type: string, format: uuid }
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 50, default: 10 }
   *       - in: query
   *         name: sort
   *         schema: { type: string, enum: [newest, highest, lowest], default: newest }
   *     responses:
   *       200:
   *         description: Published reviews
   *       404:
   *         description: Product not found
   *       422:
   *         description: Validation error
   */
  router.get(
    '/:productId/reviews',
    validate({ params: productIdParamSchema, query: productReviewsQuerySchema }),
    controller.getProductReviews,
  );

  /**
   * @openapi
   * /products/{productId}/rating-summary:
   *   get:
   *     summary: Rating average, total and distribution of a product
   *     tags: [Reviews]
   *     parameters:
   *       - in: path
   *         name: productId
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Rating summary
   *       404:
   *         description: Product not found
   *       422:
   *         description: Invalid UUID
   */
  router.get('/:productId/rating-summary', validate({ params: productIdParamSchema }), controller.getRatingSummary);

  return router;
}

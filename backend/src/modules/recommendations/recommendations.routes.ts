import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { RecommendationsController } from './recommendations.controller.js';
import { recommendationsQuerySchema } from './recommendations.validation.js';

export function createRecommendationsRoutes(
  controller: RecommendationsController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  router.use(authMiddleware);

  /**
   * @openapi
   * /recommendations:
   *   get:
   *     summary: Get personalized product recommendations for the current user
   *     description: Rule-based ranking from the user's skin profile and latest completed skin analysis.
   *     tags: [Recommendations]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 50, default: 20 }
   *       - in: query
   *         name: category
   *         description: Restrict to a category slug
   *         schema: { type: string }
   *       - in: query
   *         name: brand
   *         description: Restrict to a brand slug
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Ranked recommendations with score and reasons (empty without a skin profile)
   *       401:
   *         description: Unauthorized
   *       422:
   *         description: Validation error
   */
  router.get('/', validate({ query: recommendationsQuerySchema }), controller.getRecommendations);

  return router;
}

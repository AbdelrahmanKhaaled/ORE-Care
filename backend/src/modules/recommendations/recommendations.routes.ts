import { Router, type RequestHandler } from 'express';

import { optionalAuth } from '../../common/middlewares/optional-auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { requireFeature } from '../features/features.js';
import type { RecommendationsController } from './recommendations.controller.js';
import { productIdParamSchema, recommendationEventsSchema, recommendationsQuerySchema, sectionParamSchema, sectionQuerySchema, sectionsQuerySchema } from './recommendations.validation.js';

/** `released` covers what is new and personal. Sections that are the same for everyone, and deleting, always work. */
export function createRecommendationsRoutes(controller: RecommendationsController, authenticate: RequestHandler, released: boolean): Router {
  const router = Router();
  const guestOrCustomer = optionalAuth(authenticate);
  const feature = requireFeature(released);

  /**
   * @openapi
   * /recommendations:
   *   get:
   *     summary: Get personalized product recommendations for the current user
   *     description: >
   *       Rule-based ranking from the answers in the user's skin profile. Only products whose data is approved and that pass
   *       the customer's allergies, sensitivity, skin type and age group are returned. Skin analysis results are never used.
   *       New apps use the sections below.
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
  router.get('/', authenticate, validate({ query: recommendationsQuerySchema }), controller.getRecommendations);

  /**
   * @openapi
   * /recommendations/home:
   *   get:
   *     summary: Recommendation sections for the home page or an account page
   *     description: >
   *       Works for guests and customers. Sections without a legitimate result are left out and named in `omitted`. Send the
   *       `contextId` of a section back with impressions and clicks.
   *     tags: [Recommendations]
   *     parameters:
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 20 }
   *     responses:
   *       200: { description: "{ personalization, sections[], omitted[] }" }
   *       401: { description: A token was sent but is not valid }
   * /recommendations/products/{productId}:
   *   get:
   *     summary: Recommendation sections for a product page
   *     tags: [Recommendations]
   *     parameters:
   *       - in: path
   *         name: productId
   *         required: true
   *         schema: { type: string, format: uuid }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 20 }
   *     responses:
   *       200: { description: "{ personalization, sections[], omitted[] }" }
   *       404: { description: Product not found or not on sale }
   * /recommendations/sections/{section}:
   *   get:
   *     summary: One recommendation section
   *     tags: [Recommendations]
   *     parameters:
   *       - in: path
   *         name: section
   *         required: true
   *         schema: { type: string, enum: [FOR_YOU, COMPLETE_ROUTINE, ROUTINE_PRODUCTS, RECENTLY_VIEWED, BUY_AGAIN, POPULAR, SIMILAR, COMPLEMENTARY, BOUGHT_TOGETHER, ALSO_LIKE] }
   *       - in: query
   *         name: productId
   *         description: Needed for SIMILAR, COMPLEMENTARY, BOUGHT_TOGETHER and ALSO_LIKE
   *         schema: { type: string, format: uuid }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 20 }
   *     responses:
   *       200: { description: "{ personalization, sections[], omitted[] }" }
   *       404: { description: Product not found or not on sale }
   */
  router.get('/home', guestOrCustomer, validate({ query: sectionsQuerySchema }), controller.getHome);
  router.get('/products/:productId', guestOrCustomer, validate({ params: productIdParamSchema, query: sectionsQuerySchema }), controller.getForProduct);
  router.get('/sections/:section', guestOrCustomer, validate({ params: sectionParamSchema, query: sectionQuerySchema }), controller.getSection);

  /**
   * @openapi
   * /recommendations/events:
   *   post:
   *     summary: Report product views and how sections are used
   *     description: >
   *       PRODUCT_VIEW { productId, source?, occurredAt? }, IMPRESSION { contextId }, CLICK { contextId, productId }. Repeating a
   *       request stores nothing twice. Views are stored only for signed-in customers who allowed personal suggestions.
   *       Purchases, carts, wishlists and ratings are not accepted: the server knows them itself.
   *     tags: [Recommendations]
   *     responses:
   *       202: { description: "{ received, stored }" }
   *       403: { description: FEATURE_NOT_AVAILABLE }
   *       422: { description: Validation error }
   *       429: { description: Too many requests }
   * /recommendations/feedback/{productId}:
   *   put:
   *     summary: Not interested in this product
   *     tags: [Recommendations]
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: productId, required: true, schema: { type: string, format: uuid } }]
   *     responses:
   *       200: { description: "{ productId, notInterested: true }" }
   *       409: { description: PERSONALIZATION_NOT_ALLOWED }
   *   delete:
   *     summary: Undo "not interested"
   *     tags: [Recommendations]
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: productId, required: true, schema: { type: string, format: uuid } }]
   *     responses:
   *       200: { description: "{ productId, notInterested: false }" }
   * /recommendations/history:
   *   delete:
   *     summary: Delete what was recorded about the current user's browsing
   *     tags: [Recommendations]
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200: { description: Deleted }
   */
  router.post('/events', guestOrCustomer, feature, validate({ body: recommendationEventsSchema }), controller.recordEvents);
  router.put('/feedback/:productId', authenticate, feature, validate({ params: productIdParamSchema }), controller.setNotInterested);
  router.delete('/feedback/:productId', authenticate, validate({ params: productIdParamSchema }), controller.clearNotInterested);
  router.delete('/history', authenticate, controller.clearHistory);

  return router;
}

import { Router, type RequestHandler } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import { requireFeature } from '../features/features.js';
import type { RoutineController } from './routine.controller.js';
import * as V from './routine.validation.js';

/**
 * A customer's skin routine. Contracts: docs/api/skin-routine.md.
 *
 * @openapi
 * /routines:
 *   post:
 *     summary: Make a routine from the customer's answers and make it the active one
 *     description: >
 *       Rule-based, not AI: the same answers and product data always give the same routine. `outcome` is COMPLETE, PARTIAL,
 *       BLOCKED (nothing may be chosen for this customer) or NO_ELIGIBLE_PRODUCTS. The last two are answered with 200 and
 *       save nothing.
 *     tags: [Skin Routine]
 *     security: [{ BearerAuth: [] }]
 *     parameters:
 *       - { in: header, name: Idempotency-Key, required: false, schema: { type: string, format: uuid } }
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { useOwnedProducts: { type: boolean, default: true } } }
 *     responses:
 *       201: { description: Routine created }
 *       200: { description: Nothing was created, or a repeated request }
 *       409: { description: The data kept changing, or the key was used for another request }
 *       429: { description: Too many routines today }
 *   get:
 *     summary: Routines of the customer, newest first
 *     tags: [Skin Routine]
 *     security: [{ BearerAuth: [] }]
 *     responses:
 *       200: { description: Routine history }
 * /routines/current:
 *   get:
 *     summary: The active routine, checked against today's product data, and whether a new one can be made
 *     tags: [Skin Routine]
 *     security: [{ BearerAuth: [] }]
 *     responses:
 *       200: { description: The active routine or null }
 * /routines/{id}/steps/{stepId}/alternatives:
 *   get:
 *     summary: Products that may take the place of this step with the rest of the routine unchanged
 *     tags: [Skin Routine]
 *     security: [{ BearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *       - { in: path, name: stepId, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Up to 10 alternatives }
 *       409: { description: The routine is not active, is outdated or must be checked again }
 */
export function createRoutineRoutes(controller: RoutineController, authenticate: RequestHandler, released: boolean): Router {
  const router = Router();
  router.use(authenticate);
  const id = validate({ params: V.routineIdSchema });
  // Customers can always delete what is stored about them, also while the feature is off.
  router.delete('/:id', id, controller.delete);
  router.use(requireFeature(released));
  const versioned = validate({ params: V.routineIdSchema, body: V.versionSchema });

  router.post('/', validate({ body: V.generateRoutineSchema }), controller.generate);
  router.get('/', validate({ query: V.routineListSchema }), controller.list);
  router.get('/current', controller.current);
  router.get('/:id', id, controller.get);
  router.put('/:id/schedule', validate({ params: V.routineIdSchema, body: V.scheduleSchema }), controller.schedule);
  router.post('/:id/activate', versioned, controller.activate);
  router.post('/:id/archive', versioned, controller.archive);
  router.post('/:id/cart', validate({ params: V.routineIdSchema, body: V.addToCartSchema }), controller.addToCart);
  router.get('/:id/steps/:stepId/alternatives', validate({ params: V.routineStepSchema }), controller.alternatives);
  router.patch('/:id/steps/:stepId', validate({ params: V.routineStepSchema, body: V.replaceStepSchema }), controller.replaceStep);
  return router;
}

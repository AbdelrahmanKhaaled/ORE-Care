import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { SkinAnalysisController } from './skin-analysis.controller.js';
import {
  analysisIdParamSchema,
  analysisListQuerySchema,
  createAnalysisSchema,
} from './skin-analysis.validation.js';

export function createSkinAnalysisRoutes(
  controller: SkinAnalysisController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  router.use(authMiddleware);

  /**
   * @openapi
   * /skin-analysis:
   *   post:
   *     summary: Start a skin analysis (requires a skin profile)
   *     description: Analyses the user's skin questionnaire, together with the image when an image URL is given.
   *     tags: [Skin Analysis]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               imageUrl: { type: string, format: uri, maxLength: 2048 }
   *     responses:
   *       201:
   *         description: Analysis created with its result (status COMPLETED or FAILED)
   *       400:
   *         description: Skin profile not created yet
   *       401:
   *         description: Unauthorized
   *       409:
   *         description: Concurrent analysis start, retry
   *       422:
   *         description: Validation error
   */
  router.post('/', validate({ body: createAnalysisSchema }), controller.createAnalysis);

  /**
   * @openapi
   * /skin-analysis:
   *   get:
   *     summary: List the current user's skin analyses
   *     tags: [Skin Analysis]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
   *     responses:
   *       200:
   *         description: Paginated analysis history
   *       401:
   *         description: Unauthorized
   */
  router.get('/', validate({ query: analysisListQuerySchema }), controller.getAnalysisHistory);

  /**
   * @openapi
   * /skin-analysis/{id}:
   *   get:
   *     summary: Get one of the current user's skin analyses
   *     tags: [Skin Analysis]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Analysis details and result
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Not found (or owned by another user)
   *       422:
   *         description: Invalid UUID
   */
  router.get('/:id', validate({ params: analysisIdParamSchema }), controller.getAnalysisDetails);

  /**
   * @openapi
   * /skin-analysis/{id}:
   *   delete:
   *     summary: Delete one of the current user's skin analyses
   *     tags: [Skin Analysis]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Analysis and its scores deleted
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Not found (or owned by another user)
   *       422:
   *         description: Invalid UUID
   */
  router.delete('/:id', validate({ params: analysisIdParamSchema }), controller.deleteAnalysis);

  return router;
}

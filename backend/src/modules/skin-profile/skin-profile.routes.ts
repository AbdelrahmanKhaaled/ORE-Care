import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { SkinProfileController } from './skin-profile.controller.js';
import { versionParamSchema } from '../skin-questionnaire/questionnaire.validation.js';
import {
  ingredientSearchSchema,
  ownedProductParamSchema,
  ownedProductSchema,
  personalizationSchema,
  submitAnswersSchema,
} from './questionnaire-answers.validation.js';
import { createSkinProfileSchema, updateSkinProfileSchema } from './skin-profile.validation.js';

export function createSkinProfileRoutes(
  controller: SkinProfileController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  // ---- Public master data (no authentication) ----

  /**
   * @openapi
   * /skin-profile/skin-types:
   *   get:
   *     summary: List active skin types
   *     tags: [Skin Profile]
   *     responses:
   *       200:
   *         description: Active skin types ordered by sort order
   */
  router.get('/skin-types', controller.getSkinTypes);

  /**
   * @openapi
   * /skin-profile/concerns:
   *   get:
   *     summary: List active skin concerns
   *     tags: [Skin Profile]
   *     responses:
   *       200:
   *         description: Active skin concerns ordered by sort order
   */
  router.get('/concerns', controller.getSkinConcerns);

  /**
   * @openapi
   * /skin-profile/goals:
   *   get:
   *     summary: List active beauty goals
   *     tags: [Skin Profile]
   *     responses:
   *       200:
   *         description: Active beauty goals ordered by sort order
   */
  router.get('/goals', controller.getBeautyGoals);

  // ---- Authenticated customer profile ----

  /**
   * @openapi
   * /skin-profile:
   *   get:
   *     summary: Get the current user's skin profile (empty state if not created)
   *     tags: [Skin Profile]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Skin profile
   *       401:
   *         description: Unauthorized
   */
  router.get('/', authMiddleware, controller.getProfile);

  /**
   * @openapi
   * /skin-profile:
   *   post:
   *     summary: Create the current user's skin profile
   *     tags: [Skin Profile]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [skinTypeId, concernIds, beautyGoalIds, ageRange, productPreference]
   *             properties:
   *               skinTypeId: { type: string, format: uuid }
   *               concernIds: { type: array, maxItems: 10, items: { type: string, format: uuid } }
   *               beautyGoalIds: { type: array, maxItems: 10, items: { type: string, format: uuid } }
   *               ageRange: { type: string, enum: [AGE_18_25, AGE_25_35, AGE_35_PLUS] }
   *               productPreference: { type: string, enum: [NATURAL, PREMIUM, SIMPLE_ROUTINE] }
   *     responses:
   *       201:
   *         description: Skin profile created
   *       400:
   *         description: Referenced skin type, concern or goal does not exist / inactive
   *       401:
   *         description: Unauthorized
   *       409:
   *         description: Profile already exists
   *       422:
   *         description: Validation error
   */
  router.post('/', authMiddleware, validate({ body: createSkinProfileSchema }), controller.createProfile);

  /**
   * @openapi
   * /skin-profile:
   *   patch:
   *     summary: Update the current user's skin profile (provided selections replace old ones)
   *     tags: [Skin Profile]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               skinTypeId: { type: string, format: uuid }
   *               concernIds: { type: array, maxItems: 10, items: { type: string, format: uuid } }
   *               beautyGoalIds: { type: array, maxItems: 10, items: { type: string, format: uuid } }
   *               ageRange: { type: string, enum: [AGE_18_25, AGE_25_35, AGE_35_PLUS] }
   *               productPreference: { type: string, enum: [NATURAL, PREMIUM, SIMPLE_ROUTINE] }
   *     responses:
   *       200:
   *         description: Skin profile updated
   *       400:
   *         description: Referenced skin type, concern or goal does not exist / inactive
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Profile not created yet
   *       422:
   *         description: Validation error
   */
  router.patch('/', authMiddleware, validate({ body: updateSkinProfileSchema }), controller.updateProfile);

  /**
   * @openapi
   * /skin-profile:
   *   delete:
   *     summary: Delete the current user's skin profile and its questionnaire history
   *     description: Answers an AI analysis was run on are kept with that analysis.
   *     tags: [Skin Profile]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Skin profile deleted; GET now returns the empty state
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Profile not created yet
   */
  router.delete('/', authMiddleware, controller.deleteProfile);

  // ---- Questionnaire, owned products and privacy: docs/api/skin-profile.md ----

  router.get('/questionnaire', controller.getQuestionnaire);
  router.get('/questionnaire/versions/:version', validate({ params: versionParamSchema }), controller.getQuestionnaireVersion);
  router.get('/ingredients', validate({ query: ingredientSearchSchema }), controller.searchIngredients);

  router.get('/details', authMiddleware, controller.getDetails);
  router.put('/answers', authMiddleware, validate({ body: submitAnswersSchema }), controller.submitAnswers);
  router.delete('/data', authMiddleware, controller.deleteAllSkinData);

  router.get('/owned-products', authMiddleware, controller.listOwnedProducts);
  router.get('/owned-products/suggestions', authMiddleware, controller.suggestOwnedProducts);
  router.put(
    '/owned-products/:productId',
    authMiddleware,
    validate({ params: ownedProductParamSchema, body: ownedProductSchema }),
    controller.putOwnedProduct,
  );
  router.delete('/owned-products/:productId', authMiddleware, validate({ params: ownedProductParamSchema }), controller.removeOwnedProduct);

  router.get('/privacy', authMiddleware, controller.getPrivacy);
  router.put('/privacy', authMiddleware, validate({ body: personalizationSchema }), controller.setPersonalization);

  return router;
}

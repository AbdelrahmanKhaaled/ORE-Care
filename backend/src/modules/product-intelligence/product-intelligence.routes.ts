import { Router } from 'express';

import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { ProductIntelligenceController } from './product-intelligence.controller.js';
import * as V from './product-intelligence.validation.js';

/**
 * Mounted under the admin router, which already enforces authentication and the admin roles.
 * Reading needs PRODUCTS_VIEW, editing PRODUCTS_UPDATE. Only decisions that put data into force (approving, asking for a
 * revision, approving or withdrawing a rule) need PRODUCT_INTELLIGENCE_APPROVE.
 *
 * @openapi
 * /admin/product-intelligence/products/{id}:
 *   get:
 *     summary: Intelligence, completeness, eligibility, review state and relations of one product
 *     tags: [Admin]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200:
 *         description: Product intelligence. A product nobody edited yet is returned as an empty draft at version 0.
 *       404:
 *         description: Product not found
 *   patch:
 *     summary: Edit product intelligence (never ERP data)
 *     description: Sends the changed fields and the version that was edited. A change that affects safe use withdraws the approval.
 *     tags: [Admin]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [expectedVersion, changes]
 *             properties:
 *               expectedVersion: { type: integer, minimum: 0 }
 *               changes: { type: object }
 *     responses:
 *       200:
 *         description: Saved
 *       409:
 *         description: The product was changed by someone else
 *       422:
 *         description: Contradictory or invalid data
 * /admin/product-intelligence/products/{id}/approve:
 *   post:
 *     summary: Approve the submitted version (needs PRODUCT_INTELLIGENCE_APPROVE)
 *     description: An internal data review. It is not a medical certification.
 *     tags: [Admin]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200:
 *         description: Approved
 *       403:
 *         description: Missing PRODUCT_INTELLIGENCE_APPROVE permission
 *       409:
 *         description: Not pending review, or changed since it was opened
 *       422:
 *         description: Incomplete or contradictory data
 * /admin/product-intelligence/bulk/preview:
 *   post:
 *     summary: Show what a bulk change, template or copy would do, without saving
 *     tags: [Admin]
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Differences and problems per product
 * /admin/product-intelligence/bulk/apply:
 *   post:
 *     summary: Apply a confirmed bulk change; failures are reported per product
 *     tags: [Admin]
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Result per product
 */
export function createProductIntelligenceRoutes(controller: ProductIntelligenceController, permit: PermissionGuard): Router {
  const router = Router();
  const view = permit(PermissionCode.PRODUCTS_VIEW);
  const edit = permit(PermissionCode.PRODUCTS_UPDATE);
  const approve = permit(PermissionCode.PRODUCT_INTELLIGENCE_APPROVE);
  const params = V.productIdSchema;

  router.get('/options', view, controller.options);
  router.get('/summaries', view, validate({ query: V.summariesQuerySchema }), controller.summaries);
  router.get('/products/:id', view, validate({ params }), controller.getProduct);
  router.get('/products/:id/history', view, validate({ params, query: V.historyQuerySchema }), controller.history);
  router.patch('/products/:id', edit, validate({ params, body: V.updateIntelligenceSchema }), controller.update);
  router.put('/products/:id/relations', edit, validate({ params, body: V.replaceRelationsSchema }), controller.replaceRelations);
  router.post('/products/:id/submit', edit, validate({ params, body: V.submitReviewSchema }), controller.submit);
  router.post('/products/:id/approve', approve, validate({ params, body: V.approveSchema }), controller.approve);
  router.post('/products/:id/request-revision', approve, validate({ params, body: V.requestRevisionSchema }), controller.requestRevision);
  router.post('/bulk/preview', edit, validate({ body: V.bulkPreviewSchema }), controller.bulkPreview);
  router.post('/bulk/apply', edit, validate({ body: V.bulkApplySchema }), controller.bulkApply);

  router.get('/ingredients', view, validate({ query: V.ingredientListQuerySchema }), controller.listIngredients);
  router.post('/ingredients', edit, validate({ body: V.createIngredientSchema }), controller.createIngredient);
  router.patch('/ingredients/:id', edit, validate({ params, body: V.updateIngredientSchema }), controller.updateIngredient);

  router.get('/ingredient-groups', view, validate({ query: V.libraryListQuerySchema }), controller.listGroups);
  router.post('/ingredient-groups', edit, validate({ body: V.createGroupSchema }), controller.createGroup);
  router.patch('/ingredient-groups/:id', edit, validate({ params, body: V.updateGroupSchema }), controller.updateGroup);

  router.get('/routine-steps', view, controller.listSteps);
  router.post('/routine-steps', edit, validate({ body: V.createStepSchema }), controller.createStep);
  router.patch('/routine-steps/:id', edit, validate({ params, body: V.updateStepSchema }), controller.updateStep);

  router.get('/compatibility-rules', view, validate({ query: V.ruleListQuerySchema }), controller.listRules);
  router.post('/compatibility-rules', edit, validate({ body: V.createRuleSchema }), controller.createRule);
  router.patch('/compatibility-rules/:id', edit, validate({ params, body: V.updateRuleSchema }), controller.updateRule);
  router.post('/compatibility-rules/:id/approve', approve, validate({ params, body: V.ruleVersionSchema }), controller.approveRule);
  router.post('/compatibility-rules/:id/withdraw', approve, validate({ params, body: V.ruleVersionSchema }), controller.withdrawRule);

  router.get('/templates', view, validate({ query: V.libraryListQuerySchema }), controller.listTemplates);
  router.post('/templates', edit, validate({ body: V.createTemplateSchema }), controller.createTemplate);
  router.patch('/templates/:id', edit, validate({ params, body: V.updateTemplateSchema }), controller.updateTemplate);

  router.get('/taxonomies/:kind', view, validate({ params: V.taxonomyKindSchema }), controller.listTaxonomy);
  router.post('/taxonomies/:kind', edit, validate({ params: V.taxonomyKindSchema, body: V.createTaxonomySchema }), controller.createTaxonomy);
  router.patch('/taxonomies/:kind/:id', edit, validate({ params: V.taxonomyItemSchema, body: V.updateTaxonomySchema }), controller.updateTaxonomy);

  return router;
}

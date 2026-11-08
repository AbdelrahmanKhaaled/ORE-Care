import { Router } from 'express';

import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { AdminBannersController, BannersController } from './banners.controller.js';
import {
  bannerIdParamSchema,
  bannerListQuerySchema,
  createBannerSchema,
  reorderBannersSchema,
  updateBannerSchema,
} from './banners.validation.js';

export function createBannersRoutes(controller: BannersController): Router {
  const router = Router();

  /**
   * @openapi
   * /banners:
   *   get:
   *     summary: Live banners for a storefront placement, in slide order
   *     description: Active banners whose schedule includes now. Every content field may be null.
   *     tags: [Banners]
   *     parameters:
   *       - { in: query, name: placement, schema: { type: string, enum: [HOME_CAROUSEL, CATEGORIES, BRANDS, DEALS], default: HOME_CAROUSEL } }
   *     responses:
   *       200:
   *         description: Banners (at most 10)
   */
  router.get('/', validate({ query: bannerListQuerySchema }), controller.listLive);

  return router;
}

/** Mounted under the admin router, which already enforces authentication and the admin roles. */
export function createAdminBannersRoutes(controller: AdminBannersController, permit: PermissionGuard): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/banners:
   *   get:
   *     summary: All banners of a placement with their derived status (LIVE, SCHEDULED, EXPIRED, INACTIVE)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: placement, schema: { type: string, default: HOME_CAROUSEL } }
   *     responses:
   *       200:
   *         description: Banners in slide order
   *   post:
   *     summary: Create a banner
   *     description: >
   *       All content is optional, but a banner needs at least a heading, subheading, description or image.
   *       A button needs both its label and its link. New banners go to the end of the slider unless sortOrder is sent.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               subheading: { type: string, nullable: true, maxLength: 120 }
   *               heading: { type: string, nullable: true, maxLength: 200, description: 'A line break highlights the last line' }
   *               description: { type: string, nullable: true, maxLength: 600 }
   *               imageUrl: { type: string, nullable: true }
   *               highlights:
   *                 type: array
   *                 maxItems: 6
   *                 nullable: true
   *                 items:
   *                   type: object
   *                   required: [title]
   *                   properties:
   *                     title: { type: string, maxLength: 60 }
   *                     text: { type: string, nullable: true, maxLength: 120 }
   *                     icon: { type: string, nullable: true }
   *               ctaLabel: { type: string, nullable: true }
   *               ctaUrl: { type: string, nullable: true, description: 'Site path (/brands) or http(s) URL' }
   *               secondaryCtaLabel: { type: string, nullable: true }
   *               secondaryCtaUrl: { type: string, nullable: true }
   *               startsAt: { type: string, format: date-time, nullable: true }
   *               endsAt: { type: string, format: date-time, nullable: true }
   *               isActive: { type: boolean, default: true }
   *     responses:
   *       201:
   *         description: Banner created
   *       422:
   *         description: Validation error
   * /admin/banners/order:
   *   put:
   *     summary: Save the slide order
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [ids]
   *             properties:
   *               ids: { type: array, items: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Banners in their new order
   *       404:
   *         description: An ID was not found
   * /admin/banners/{id}:
   *   get:
   *     summary: One banner
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Banner
   *       404:
   *         description: Banner not found
   *   patch:
   *     summary: Edit a banner (any subset of the create fields; null or "" clears a field)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Banner updated
   *       404:
   *         description: Banner not found
   *   delete:
   *     summary: Delete a banner
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Banner deleted
   *       404:
   *         description: Banner not found
   */
  router.get('/banners', permit(PermissionCode.BANNERS_VIEW), validate({ query: bannerListQuerySchema }), controller.list);
  router.post('/banners', permit(PermissionCode.BANNERS_CREATE), validate({ body: createBannerSchema }), controller.create);
  router.put('/banners/order', permit(PermissionCode.BANNERS_UPDATE), validate({ body: reorderBannersSchema }), controller.reorder);
  router.get('/banners/:id', permit(PermissionCode.BANNERS_VIEW), validate({ params: bannerIdParamSchema }), controller.getById);
  router.patch(
    '/banners/:id',
    permit(PermissionCode.BANNERS_UPDATE),
    validate({ params: bannerIdParamSchema, body: updateBannerSchema }),
    controller.update,
  );
  router.delete('/banners/:id', permit(PermissionCode.BANNERS_DELETE), validate({ params: bannerIdParamSchema }), controller.remove);

  return router;
}

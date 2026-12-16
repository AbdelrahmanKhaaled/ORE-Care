import { Router } from 'express';

import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { AdminSettingsController } from './settings.controller.js';
import { updateShippingSettingsSchema } from './settings.validation.js';

/** Mounted under the admin router, which already enforces authentication and the ADMIN / SUPER_ADMIN roles. */
export function createAdminSettingsRoutes(controller: AdminSettingsController, permit: PermissionGuard): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/settings/shipping:
   *   get:
   *     summary: Current shipping fee and free-shipping threshold (all regions)
   *     description: >
   *       Delivery orders whose products subtotal (after product discounts, before coupon, loyalty and fees) is below
   *       freeShippingThreshold pay shippingFee; at or above it shipping is free. Pickup orders never pay shipping.
   *       isConfigured is false while the initial defaults are served because no value was stored yet.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: >
   *           { shippingFee: number, freeShippingThreshold: number, currency: "SAR", scope: "ALL_REGIONS",
   *             isConfigured: boolean, updatedAt: string|null, updatedBy: { id, fullName }|null }
   *       401: { $ref: '#/components/responses/AdminUnauthorized' }
   *       403: { $ref: '#/components/responses/AdminForbidden' }
   *   patch:
   *     summary: Change the shipping fee and/or the free-shipping threshold
   *     description: >
   *       Applies to previews and orders placed from now on, on every server instance, without a restart. Existing
   *       orders keep the shipping fee they were charged. Audited as SETTINGS / SHIPPING_SETTINGS_UPDATED.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             additionalProperties: false
   *             minProperties: 1
   *             properties:
   *               shippingFee: { type: number, minimum: 0, multipleOf: 0.01, example: 20 }
   *               freeShippingThreshold: { type: number, minimum: 0, multipleOf: 0.01, example: 150 }
   *     responses:
   *       200:
   *         description: The saved settings (same shape as GET)
   *       400:
   *         description: Validation failed (negative, more than 2 decimals, not a number, unknown field, empty body)
   *       401: { $ref: '#/components/responses/AdminUnauthorized' }
   *       403: { $ref: '#/components/responses/AdminForbidden' }
   */
  router.get('/settings/shipping', permit([PermissionCode.SETTINGS_VIEW, PermissionCode.SETTINGS_UPDATE]), controller.getShipping);
  router.patch(
    '/settings/shipping',
    permit(PermissionCode.SETTINGS_UPDATE),
    validate({ body: updateShippingSettingsSchema }),
    controller.updateShipping,
  );

  return router;
}

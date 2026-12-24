import { Router, type RequestHandler } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { AdminCouponsController } from './coupons.controller.js';
import {
  adminCouponListQuerySchema,
  adminCouponRedemptionListQuerySchema,
  couponIdParamSchema,
  couponStatusSchema,
  createCouponSchema,
  updateCouponSchema,
} from './coupons.validation.js';

/** Mounted under the admin router, which already enforces authentication and the admin roles. */
export function createAdminCouponsRoutes(
  controller: AdminCouponsController,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/coupons:
   *   get:
   *     summary: List coupons (newest first)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Part of the code" }
   *       - { in: query, name: type, schema: { type: string, enum: [PERCENTAGE, FIXED_AMOUNT, FREE_DELIVERY] } }
   *       - { in: query, name: status, schema: { type: string, enum: [ACTIVE, SCHEDULED, EXPIRED, EXHAUSTED, INACTIVE] } }
   *     responses:
   *       200:
   *         description: Paginated coupons with their derived status
   *       403:
   *         description: Missing COUPONS_VIEW permission
   *   post:
   *     summary: Create a coupon
   *     description: Codes are stored in upper case. PERCENTAGE value is 0-100 (exclusive of 0); FIXED_AMOUNT value is an amount in SAR; FREE_DELIVERY value must be 0. maxDiscountAmount applies to PERCENTAGE only.
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [code, discountType, discountValue]
   *             properties:
   *               code: { type: string, pattern: '^[A-Za-z0-9_-]{3,40}$' }
   *               description: { type: string, nullable: true, maxLength: 255 }
   *               discountType: { type: string, enum: [PERCENTAGE, FIXED_AMOUNT, FREE_DELIVERY] }
   *               discountValue: { type: number, minimum: 0 }
   *               maxDiscountAmount: { type: number, nullable: true }
   *               minOrderAmount: { type: number, nullable: true }
   *               usageLimitTotal: { type: integer, minimum: 1, nullable: true }
   *               usageLimitPerUser: { type: integer, minimum: 1, nullable: true }
   *               startsAt: { type: string, format: date-time, nullable: true }
   *               endsAt: { type: string, format: date-time, nullable: true }
   *               isActive: { type: boolean, default: true }
   *     responses:
   *       201:
   *         description: Created coupon with usage
   *       403:
   *         description: Missing COUPONS_CREATE permission
   *       409:
   *         description: Code already exists (COUPON_CODE_TAKEN)
   *       422:
   *         description: Validation error
   * /admin/coupons/redemptions:
   *   get:
   *     summary: Coupon redemption history (newest first)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
   *       - { in: query, name: couponId, schema: { type: string, format: uuid } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Coupon code, order number, customer name or phone" }
   *       - { in: query, name: from, schema: { type: string, format: date-time } }
   *       - { in: query, name: to, schema: { type: string, format: date-time } }
   *     responses:
   *       200:
   *         description: Paginated redemptions with customer, order and discount
   *       403:
   *         description: Missing COUPONS_VIEW permission
   * /admin/coupons/{id}:
   *   get:
   *     summary: One coupon with its usage
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Coupon, derived status and usage totals
   *       404:
   *         description: Coupon not found
   *   patch:
   *     summary: Edit a coupon (any subset of the create fields)
   *     description: The code cannot change once the coupon has been used (COUPON_CODE_LOCKED).
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Updated coupon with usage
   *       403:
   *         description: Missing COUPONS_UPDATE permission
   *       409:
   *         description: Code taken or locked
   *       422:
   *         description: Validation error
   * /admin/coupons/{id}/status:
   *   patch:
   *     summary: Enable or disable a coupon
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
   *             required: [isActive]
   *             properties:
   *               isActive: { type: boolean }
   *     responses:
   *       200:
   *         description: Updated coupon with usage
   *       403:
   *         description: Missing COUPONS_UPDATE permission
   */
  router.get(
    '/coupons',
    permit(PermissionCode.COUPONS_VIEW),
    validate({ query: adminCouponListQuerySchema }),
    controller.list,
  );
  router.post(
    '/coupons',
    permit(PermissionCode.COUPONS_CREATE),
    validate({ body: createCouponSchema }),
    controller.create,
  );
  router.get(
    '/coupons/redemptions',
    permit(PermissionCode.COUPONS_VIEW),
    validate({ query: adminCouponRedemptionListQuerySchema }),
    controller.listRedemptions,
  );
  router.get(
    '/coupons/:id',
    permit(PermissionCode.COUPONS_VIEW),
    validate({ params: couponIdParamSchema }),
    controller.getById,
  );
  router.patch(
    '/coupons/:id',
    permit(PermissionCode.COUPONS_UPDATE),
    validate({ params: couponIdParamSchema, body: updateCouponSchema }),
    controller.update,
  );
  router.patch(
    '/coupons/:id/status',
    permit(PermissionCode.COUPONS_UPDATE),
    validate({ params: couponIdParamSchema, body: couponStatusSchema }),
    controller.setStatus,
  );

  return router;
}

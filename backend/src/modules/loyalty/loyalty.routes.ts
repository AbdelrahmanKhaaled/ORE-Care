import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { AdminLoyaltyController, LoyaltyController } from './loyalty.controller.js';
import {
  adminLoyaltyCustomerListQuerySchema,
  adminLoyaltyTransactionListQuerySchema,
  loyaltyHistoryQuerySchema,
  loyaltyUserIdParamSchema,
} from './loyalty.validation.js';

export function createLoyaltyRoutes(
  controller: LoyaltyController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  router.use(authMiddleware);

  /**
   * @openapi
   * /loyalty:
   *   get:
   *     summary: Current user's loyalty points balance and its SAR value
   *     description: Points are earned when an order is delivered (100 SAR of products = 20 points) and redeemed at checkout (10 points = 1 SAR). Points never expire.
   *     tags: [Loyalty]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Balance, balance value, currency and the earn/redeem rates
   *       401:
   *         description: Unauthorized
   * /loyalty/transactions:
   *   get:
   *     summary: Current user's points history (newest first)
   *     tags: [Loyalty]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
   *     responses:
   *       200:
   *         description: Paginated EARN, REDEEM and REVERSAL entries with the related order
   *       401:
   *         description: Unauthorized
   *       422:
   *         description: Invalid pagination
   */
  router.get('/', controller.getSummary);
  router.get('/transactions', validate({ query: loyaltyHistoryQuerySchema }), controller.getHistory);

  return router;
}

/** Mounted under the admin router, which already enforces authentication and the admin roles. */
export function createAdminLoyaltyRoutes(
  controller: AdminLoyaltyController,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/loyalty/customers:
   *   get:
   *     summary: Customers with their points balance (highest balance first)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Name, phone or email" }
   *     responses:
   *       200:
   *         description: Paginated customers with balances
   *       403:
   *         description: Missing LOYALTY_VIEW permission
   * /admin/loyalty/customers/{userId}:
   *   get:
   *     summary: One customer's balance and points totals by type
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: userId, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Customer balance and totals
   *       403:
   *         description: Missing LOYALTY_VIEW permission
   *       404:
   *         description: Customer not found
   * /admin/loyalty/transactions:
   *   get:
   *     summary: Points ledger across customers (newest first)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Customer name, phone, email or order number" }
   *       - { in: query, name: userId, schema: { type: string, format: uuid } }
   *       - { in: query, name: type, schema: { type: string, enum: [EARN, REDEEM, REVERSAL] } }
   *       - { in: query, name: from, schema: { type: string, format: date-time } }
   *       - { in: query, name: to, schema: { type: string, format: date-time } }
   *     responses:
   *       200:
   *         description: Paginated ledger entries with customer and order
   *       403:
   *         description: Missing LOYALTY_VIEW permission
   *       422:
   *         description: Invalid filters
   */
  router.get(
    '/loyalty/customers',
    permit(PermissionCode.LOYALTY_VIEW),
    validate({ query: adminLoyaltyCustomerListQuerySchema }),
    controller.listCustomers,
  );
  router.get(
    '/loyalty/customers/:userId',
    permit(PermissionCode.LOYALTY_VIEW),
    validate({ params: loyaltyUserIdParamSchema }),
    controller.getCustomer,
  );
  router.get(
    '/loyalty/transactions',
    permit(PermissionCode.LOYALTY_VIEW),
    validate({ query: adminLoyaltyTransactionListQuerySchema }),
    controller.listTransactions,
  );

  return router;
}

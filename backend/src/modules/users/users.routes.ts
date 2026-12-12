import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { UsersController } from './users.controller.js';
import { cancelDeletionBodySchema } from './account-deletion.validation.js';
import {
  addressIdParamSchema,
  createAddressSchema,
  updateAddressSchema,
  updateProfileSchema,
} from './users.validation.js';

export function createUsersRoutes(
  controller: UsersController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  // Enforce authentication on all user routes
  router.use(authMiddleware);

  /**
   * @openapi
   * /users/me:
   *   get:
   *     summary: Get current authenticated user profile
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: User profile retrieved successfully
   *       401:
   *         description: Unauthorized - missing or invalid token
   *       404:
   *         description: User not found
   */
  router.get('/me', controller.getProfile);

  /**
   * @openapi
   * /users/me:
   *   patch:
   *     summary: Update profile details for current user
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               fullName:
   *                 type: string
   *               email:
   *                 type: string
   *               avatarUrl:
   *                 type: string
   *               gender:
   *                 type: string
   *                 enum: [FEMALE, MALE, PREFER_NOT_TO_SAY]
   *               dateOfBirth:
   *                 type: string
   *                 format: date
   *               preferredAreaId:
   *                 type: string
   *               preferredLanguage:
   *                 type: string
   *                 enum: [en, ar]
   *                 description: App language; notification titles and bodies are sent in it (English by default)
   *     responses:
   *       200:
   *         description: Profile updated successfully
   *       400:
   *         description: Validation error
   *       401:
   *         description: Unauthorized
   *       409:
   *         description: Email conflict
   */
  router.patch('/me', validate({ body: updateProfileSchema }), controller.updateProfile);

  /**
   * @openapi
   * /users/me:
   *   delete:
   *     summary: Delete the current customer's account
   *     description: >
   *       Removes the customer's personal data (profile, addresses, cart, wishlist, in-app notifications, skin
   *       profile/analysis), revokes every session (refresh tokens) and removes every push device token. The account
   *       row is anonymized and marked deleted; orders, payments, loyalty and coupon records are kept for business and
   *       legal retention. The same phone number can register a new account afterwards. Any access token of the
   *       account is rejected from then on (401). Administrator accounts cannot be deleted here (403).
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "Account deleted: { deleted: true, deletedAt }"
   *       401:
   *         description: Unauthorized (missing/invalid token, or the account is already deleted)
   *       403:
   *         description: Administrator account
   */
  router.delete('/me', controller.deleteAccount);

  /**
   * @openapi
   * /users/me/account-deletion:
   *   post:
   *     summary: Request deletion of the current account
   *     description: >
   *       Deletes the account at once when the customer has no blocking orders (200). Otherwise a request with status
   *       BLOCKED_BY_ACTIVE_ORDERS is recorded (202) and the account is kept. The user is always the token owner.
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Account deleted
   *       202:
   *         description: Deletion request recorded, blocked by active orders
   *       403:
   *         description: Administrator account
   *   get:
   *     summary: Status of the current account deletion request
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Latest account deletion request
   *       404:
   *         description: No request exists
   */
  router.post('/me/account-deletion', controller.requestAccountDeletion);
  router.get('/me/account-deletion', controller.getAccountDeletion);

  /**
   * @openapi
   * /users/me/account-deletion/cancel:
   *   post:
   *     summary: Cancel the open account deletion request
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Request cancelled
   *       404:
   *         description: No request exists
   *       409:
   *         description: The request is already resolved
   */
  router.post('/me/account-deletion/cancel', validate({ body: cancelDeletionBodySchema }), controller.cancelAccountDeletion);

  /**
   * @openapi
   * /users/delivery-areas:
   *   get:
   *     summary: List active cities with the areas addresses can be delivered to
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Cities, each with its active deliverable areas
   *       401:
   *         description: Unauthorized
   */
  router.get('/delivery-areas', controller.getDeliveryAreas);

  /**
   * @openapi
   * /users/addresses:
   *   get:
   *     summary: List all saved addresses for current user
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: List of user addresses
   *       401:
   *         description: Unauthorized
   */
  router.get('/addresses', controller.getAddresses);

  /**
   * @openapi
   * /users/addresses:
   *   post:
   *     summary: Create a new shipping address
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [areaId, recipientName, recipientPhone, street, building]
   *             properties:
   *               areaId:
   *                 type: string
   *               label:
   *                 type: string
   *                 default: Home
   *               recipientName:
   *                 type: string
   *               recipientPhone:
   *                 type: string
   *               street:
   *                 type: string
   *               building:
   *                 type: string
   *               floor:
   *                 type: string
   *               apartment:
   *                 type: string
   *               landmark:
   *                 type: string
   *               isDefault:
   *                 type: boolean
   *     responses:
   *       201:
   *         description: Address created successfully
   *       400:
   *         description: Validation error or invalid area
   *       401:
   *         description: Unauthorized
   */
  router.post('/addresses', validate({ body: createAddressSchema }), controller.createAddress);

  /**
   * @openapi
   * /users/addresses/{id}:
   *   patch:
   *     summary: Update an existing address
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               areaId:
   *                 type: string
   *               label:
   *                 type: string
   *               recipientName:
   *                 type: string
   *               recipientPhone:
   *                 type: string
   *               street:
   *                 type: string
   *               building:
   *                 type: string
   *               floor:
   *                 type: string
   *               apartment:
   *                 type: string
   *               landmark:
   *                 type: string
   *               isDefault:
   *                 type: boolean
   *     responses:
   *       200:
   *         description: Address updated successfully
   *       400:
   *         description: Validation error
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - cannot edit another user's address
   *       404:
   *         description: Address not found
   */
  router.patch(
    '/addresses/:id',
    validate({ params: addressIdParamSchema, body: updateAddressSchema }),
    controller.updateAddress,
  );

  /**
   * @openapi
   * /users/addresses/{id}:
   *   delete:
   *     summary: Delete an address
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Address deleted successfully
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - cannot delete another user's address
   *       404:
   *         description: Address not found
   */
  router.delete(
    '/addresses/:id',
    validate({ params: addressIdParamSchema }),
    controller.deleteAddress,
  );

  /**
   * @openapi
   * /users/addresses/{id}/default:
   *   patch:
   *     summary: Set an address as the default address
   *     tags: [Users]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema:
   *           type: string
   *     responses:
   *       200:
   *         description: Default address set successfully
   *       401:
   *         description: Unauthorized
   *       403:
   *         description: Forbidden - cannot modify another user's address
   *       404:
   *         description: Address not found
   */
  router.patch(
    '/addresses/:id/default',
    validate({ params: addressIdParamSchema }),
    controller.setDefaultAddress,
  );

  return router;
}

/**
 * Account routes mounted under /auth (DELETE /auth/me is an alias of DELETE /users/me for the mobile app).
 * Authentication is applied per route so the public /auth endpoints (login, refresh, ...) are unaffected.
 */
export function createAccountRoutes(
  controller: UsersController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  /**
   * @openapi
   * /auth/me:
   *   delete:
   *     summary: Delete the current customer's account
   *     description: >
   *       Removes the customer's personal data (profile, addresses, cart, wishlist, in-app notifications, skin
   *       profile/analysis), revokes every session (refresh tokens) and removes every push device token. The account
   *       row is anonymized and marked deleted; orders, payments, loyalty and coupon records are kept for business and
   *       legal retention. The same phone number can register a new account afterwards. Any access token of the
   *       account is rejected from then on (401). Administrator accounts cannot be deleted here (403).
   *     tags: [Auth]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "Account deleted: { deleted: true, deletedAt }"
   *       401:
   *         description: Unauthorized (missing/invalid token, or the account is already deleted)
   *       403:
   *         description: Administrator account
   */
  router.delete('/me', authMiddleware, controller.deleteAccount);

  return router;
}

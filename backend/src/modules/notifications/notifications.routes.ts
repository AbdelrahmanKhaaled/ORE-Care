import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { NotificationsController } from './notifications.controller.js';
import {
  notificationIdParamSchema,
  notificationListQuerySchema,
  registerDeviceTokenSchema,
  removeDeviceTokenSchema,
} from './notifications.validation.js';

export function createNotificationsRoutes(
  controller: NotificationsController,
  authMiddleware: RequestHandler = defaultAuthenticate,
): Router {
  const router = Router();

  router.use(authMiddleware);

  /**
   * @openapi
   * /notifications:
   *   get:
   *     summary: List the current user's notifications (newest first)
   *     tags: [Notifications]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, minimum: 1, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
   *       - in: query
   *         name: unread
   *         description: true = unread only, false = read only
   *         schema: { type: string, enum: ['true', 'false'] }
   *       - in: query
   *         name: type
   *         schema: { type: string, enum: [ORDER_STATUS, PROMOTION, ROUTINE, SYSTEM] }
   *     responses:
   *       200:
   *         description: Paginated notifications
   *       401:
   *         description: Unauthorized
   *       422:
   *         description: Validation error
   */
  router.get('/', validate({ query: notificationListQuerySchema }), controller.getNotifications);

  /**
   * @openapi
   * /notifications/unread-count:
   *   get:
   *     summary: Number of unread notifications
   *     tags: [Notifications]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "{ unreadCount: number }"
   *       401:
   *         description: Unauthorized
   */
  router.get('/unread-count', controller.getUnreadCount);

  /**
   * @openapi
   * /notifications/read-all:
   *   patch:
   *     summary: Mark all of the current user's notifications as read
   *     tags: [Notifications]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "{ updatedCount: number }"
   *       401:
   *         description: Unauthorized
   */
  router.patch('/read-all', controller.markAllAsRead);

  /**
   * @openapi
   * /notifications/{id}/read:
   *   patch:
   *     summary: Mark one notification as read
   *     tags: [Notifications]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string, format: uuid }
   *     responses:
   *       200:
   *         description: Updated notification
   *       401:
   *         description: Unauthorized
   *       404:
   *         description: Not found (or owned by another user)
   *       422:
   *         description: Invalid UUID
   */
  router.patch('/:id/read', validate({ params: notificationIdParamSchema }), controller.markAsRead);

  /**
   * @openapi
   * /notifications/device-token:
   *   post:
   *     summary: Register this device's Firebase Cloud Messaging token for push notifications
   *     description: >
   *       Idempotent. The token is stored once and belongs to the signed-in user; registering a token that another
   *       account registered moves it to this user, so the other account stops receiving pushes on the device.
   *       The token is a push address only and is never accepted as a login credential.
   *     tags: [Notifications]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [token, platform]
   *             properties:
   *               token: { type: string, maxLength: 4096, example: "fcm-registration-token" }
   *               platform: { type: string, enum: [android, ios] }
   *     responses:
   *       200:
   *         description: "{ id, platform, registeredAt, lastSeenAt }"
   *       401:
   *         description: Unauthorized
   *       422:
   *         description: Missing/empty token or platform other than android/ios
   *   delete:
   *     summary: Unregister one of the current user's device tokens (logout or notifications disabled)
   *     description: Only a token registered to the signed-in user is removed. Call it before POST /auth/logout.
   *     tags: [Notifications]
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [token]
   *             properties:
   *               token: { type: string }
   *     responses:
   *       200:
   *         description: "{ removed: boolean } (false when the token was not registered to this user)"
   *       401:
   *         description: Unauthorized
   *       422:
   *         description: Missing or empty token
   */
  router.post('/device-token', validate({ body: registerDeviceTokenSchema }), controller.registerDeviceToken);
  router.delete('/device-token', validate({ body: removeDeviceTokenSchema }), controller.removeDeviceToken);

  return router;
}

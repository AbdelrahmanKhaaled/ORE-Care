import { Router, type RequestHandler } from 'express';

import { authenticate as defaultAuthenticate } from '../../common/middlewares/auth.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import type { NotificationsController } from './notifications.controller.js';
import { notificationIdParamSchema, notificationListQuerySchema } from './notifications.validation.js';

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

  return router;
}

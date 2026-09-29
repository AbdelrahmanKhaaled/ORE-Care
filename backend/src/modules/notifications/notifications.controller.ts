import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { NotificationsService } from './notifications.service.js';
import type { NotificationIdParamInput, NotificationListQueryInput } from './notifications.validation.js';

export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  /**
   * Lists the current user's notifications.
   * GET /api/notifications
   */
  getNotifications = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const query = getValidated<NotificationListQueryInput>(req, 'query');
    const result = await this.notificationsService.getNotifications(userId, query);
    sendSuccess(res, result, 'Notifications retrieved successfully', 200);
  };

  /**
   * Returns the number of unread notifications.
   * GET /api/notifications/unread-count
   */
  getUnreadCount = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.notificationsService.getUnreadCount(userId);
    sendSuccess(res, result, 'Unread count retrieved successfully', 200);
  };

  /**
   * Marks one notification as read.
   * PATCH /api/notifications/:id/read
   */
  markAsRead = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const { id } = getValidated<NotificationIdParamInput>(req, 'params');
    const result = await this.notificationsService.markAsRead(userId, id);
    sendSuccess(res, result, 'Notification marked as read', 200);
  };

  /**
   * Marks all of the user's notifications as read.
   * PATCH /api/notifications/read-all
   */
  markAllAsRead = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.notificationsService.markAllAsRead(userId);
    sendSuccess(res, result, 'All notifications marked as read', 200);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}

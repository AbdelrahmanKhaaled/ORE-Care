import { z } from 'zod';

import { NotificationType } from '../../generated/prisma/enums.js';

const notificationTypeValues = Object.values(NotificationType) as [NotificationType, ...NotificationType[]];

export const notificationIdParamSchema = z.object({
  id: z
    .string({ message: 'Notification ID is required' })
    .trim()
    .pipe(z.uuid({ message: 'Notification ID must be a valid UUID' })),
});

export type NotificationIdParamInput = z.infer<typeof notificationIdParamSchema>;

export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
  unread: z
    .enum(['true', 'false'], { message: 'Unread must be true or false' })
    .transform((value) => value === 'true')
    .optional(),
  type: z
    .enum(notificationTypeValues, { message: `Type must be one of: ${notificationTypeValues.join(', ')}` })
    .optional(),
});

export type NotificationListQueryInput = z.infer<typeof notificationListQuerySchema>;

/** Internal input from other modules (column limits: title 150, body 500). */
export const createNotificationSchema = z.object({
  userId: z.uuid({ message: 'User ID must be a valid UUID' }),
  type: z.enum(notificationTypeValues),
  title: z.string().trim().min(1, 'Title is required').max(150, 'Title cannot exceed 150 characters'),
  message: z.string().trim().min(1, 'Message is required').max(500, 'Message cannot exceed 500 characters'),
  data: z.json().optional(),
  eventKey: z.string().trim().min(1).max(200).optional(),
});

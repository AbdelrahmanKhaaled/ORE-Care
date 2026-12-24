import { z } from 'zod';

import { FulfillmentType, OrderStatus } from '../../generated/prisma/enums.js';
import { CUSTOMER_CANCEL_REASON_CODES } from './orders.cancellation.js';

const uuidField = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

export const cancelOrderSchema = z
  .object({
    reasonCode: z.enum(CUSTOMER_CANCEL_REASON_CODES, { message: `Reason code must be one of: ${CUSTOMER_CANCEL_REASON_CODES.join(', ')}` }).optional(),
    reason: z
      .string({ message: 'Reason must be a string' })
      .trim()
      .min(1, 'Reason cannot be empty')
      .max(255, 'Reason cannot exceed 255 characters')
      .optional(),
  })
  // Unknown members (userId, status, ...) are rejected, not ignored: nothing but the reason can be submitted.
  .strict();
export type CancelOrderBodyInput = z.infer<typeof cancelOrderSchema>;

const orderStatusValues = Object.values(OrderStatus) as [OrderStatus, ...OrderStatus[]];

export const createOrderSchema = z.object({
  fulfillmentType: z.enum(FulfillmentType).default(FulfillmentType.DELIVERY),
  addressId: uuidField('Address ID').optional(),
  branchId: z.never({ message: 'The collection branch is selected by an administrator' }).optional(),
  notes: z
    .string({ message: 'Notes must be a string' })
    .trim()
    .min(1, 'Notes cannot be empty')
    .max(500, 'Notes cannot exceed 500 characters')
    .optional(),
  loyaltyPoints: z
    .number({ message: 'Loyalty points must be a number' })
    .int('Loyalty points must be a whole number')
    .min(0, 'Loyalty points cannot be negative')
    .max(1_000_000_000, 'Loyalty points are too large')
    .optional(),
  couponCode: z
    .string({ message: 'Coupon code must be a string' })
    .trim()
    .max(40, 'Coupon code cannot exceed 40 characters')
    .transform((value) => value.toUpperCase() || null)
    .nullable()
    .optional(),
}).superRefine((data, ctx) => {
  if (data.fulfillmentType === FulfillmentType.DELIVERY && !data.addressId) {
    ctx.addIssue({ code: 'custom', path: ['addressId'], message: 'Address ID is required for delivery' });
  }
  if (data.fulfillmentType === FulfillmentType.PICKUP && data.addressId) {
    ctx.addIssue({ code: 'custom', path: ['addressId'], message: 'Pickup orders do not use a delivery address' });
  }
});

export const pickupConfigurationSchema = z.object({
  branchId: uuidField('Branch ID'),
  estimatedReadyAt: z.coerce.date().min(new Date(0)).optional(),
}).strict();

export type CreateOrderBodyInput = z.infer<typeof createOrderSchema>;

export const orderIdParamSchema = z.object({
  id: uuidField('Order ID'),
});

export type OrderIdParamInput = z.infer<typeof orderIdParamSchema>;

/** PATCH /orders/:id/confirm: the body (and its note) is optional. The note is shown to the customer. */
export const confirmOrderSchema = z
  .object({
    note: z
      .string({ message: 'Note must be a string' })
      .trim()
      .min(1, 'Note cannot be empty')
      .max(255, 'Note cannot exceed 255 characters')
      .optional(),
  })
  .default({});
export type ConfirmOrderBodyInput = z.infer<typeof confirmOrderSchema>;

export const updateOrderStatusSchema = z.object({
  status: z.enum(orderStatusValues, {
    message: `Status must be one of: ${orderStatusValues.join(', ')}`,
  }),
  note: z
    .string({ message: 'Note must be a string' })
    .trim()
    .min(1, 'Note cannot be empty')
    .max(255, 'Note cannot exceed 255 characters')
    .optional(),
});

export type UpdateOrderStatusBodyInput = z.infer<typeof updateOrderStatusSchema>;

const reviewRatingSchema = z
  .number({ message: 'Rating must be a number' })
  .int('Rating must be a whole number')
  .min(1, 'Rating must be between 1 and 5')
  .max(5, 'Rating must be between 1 and 5');

const reviewCommentSchema = z
  .string({ message: 'Comment must be a string' })
  .trim()
  .min(3, 'Comment must be at least 3 characters')
  .max(2000, 'Comment cannot exceed 2000 characters')
  .optional();

export const MAX_ORDER_REVIEW_ITEMS = 50;

/**
 * `items` rates each product of the order on its own. The order-wide `rating` / `comment` form is
 * still accepted from older clients and applies the same rating to every product.
 */
export const createOrderReviewSchema = z
  .object({
    items: z
      .array(
        z.object({
          productId: uuidField('Product ID'),
          rating: reviewRatingSchema,
          comment: reviewCommentSchema,
        }),
      )
      .min(1, 'Rate at least one product')
      .max(MAX_ORDER_REVIEW_ITEMS, `An order review cannot exceed ${MAX_ORDER_REVIEW_ITEMS} products`)
      .optional(),
    rating: reviewRatingSchema.optional(),
    comment: reviewCommentSchema,
  })
  .superRefine((data, ctx) => {
    if (data.items && data.rating !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['rating'], message: 'Send either items or rating, not both' });
    }
    if (!data.items && data.rating === undefined) {
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Rate each product in the order' });
    }
    const seen = new Set<string>();
    data.items?.forEach((item, index) => {
      if (seen.has(item.productId)) {
        ctx.addIssue({ code: 'custom', path: ['items', index, 'productId'], message: 'Each product can only be rated once' });
      }
      seen.add(item.productId);
    });
  });

export type CreateOrderReviewBodyInput = z.infer<typeof createOrderReviewSchema>;

const paginationFields = {
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
};

export const ORDER_LIST_SCOPES = ['current', 'past'] as const;

export const orderListQuerySchema = z.object({
  ...paginationFields,
  scope: z
    .enum(ORDER_LIST_SCOPES, { message: `Scope must be one of: ${ORDER_LIST_SCOPES.join(', ')}` })
    .optional(),
});

export type OrderListQueryInput = z.infer<typeof orderListQuerySchema>;

export const adminOrderListQuerySchema = z
  .object({
    ...paginationFields,
    status: z.enum(orderStatusValues).optional(),
    fulfillmentType: z.enum(FulfillmentType).optional(),
    search: z.string().trim().min(1, 'Search cannot be empty').max(100, 'Search cannot exceed 100 characters').optional(),
    from: z.coerce.date({ message: 'From must be a valid date' }).optional(),
    to: z.coerce.date({ message: 'To must be a valid date' }).optional(),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'From must be before To',
    path: ['from'],
  });

export type AdminOrderListQueryInput = z.infer<typeof adminOrderListQuerySchema>;

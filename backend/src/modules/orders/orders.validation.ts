import { z } from 'zod';

import { OrderStatus } from '../../generated/prisma/enums.js';

const uuidField = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const orderStatusValues = Object.values(OrderStatus) as [OrderStatus, ...OrderStatus[]];

export const createOrderSchema = z.object({
  addressId: uuidField('Address ID'),
  notes: z
    .string({ message: 'Notes must be a string' })
    .trim()
    .min(1, 'Notes cannot be empty')
    .max(500, 'Notes cannot exceed 500 characters')
    .optional(),
});

export type CreateOrderBodyInput = z.infer<typeof createOrderSchema>;

export const orderIdParamSchema = z.object({
  id: uuidField('Order ID'),
});

export type OrderIdParamInput = z.infer<typeof orderIdParamSchema>;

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

const paginationFields = {
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
};

export const orderListQuerySchema = z.object(paginationFields);

export type OrderListQueryInput = z.infer<typeof orderListQuerySchema>;

export const adminOrderListQuerySchema = z
  .object({
    ...paginationFields,
    status: z.enum(orderStatusValues).optional(),
    search: z.string().trim().min(1, 'Search cannot be empty').max(100, 'Search cannot exceed 100 characters').optional(),
    from: z.coerce.date({ message: 'From must be a valid date' }).optional(),
    to: z.coerce.date({ message: 'To must be a valid date' }).optional(),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'From must be before To',
    path: ['from'],
  });

export type AdminOrderListQueryInput = z.infer<typeof adminOrderListQuerySchema>;

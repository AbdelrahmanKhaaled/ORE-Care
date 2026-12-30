import { z } from 'zod';

import {
  OrderStatus,
  ProductStatus,
  ReviewStatus,
  UserRole,
  UserStatus,
} from '../../generated/prisma/enums.js';
import { intelligenceListFilters } from '../product-intelligence/product-intelligence.validation.js';
import { ADMIN_CANCEL_REASON_CODES } from '../orders/orders.cancellation.js';

export { adminOrderListQuerySchema, type AdminOrderListQueryInput } from '../orders/orders.validation.js';
export {
  movementListQuerySchema,
  productIdParamSchema,
  type MovementListQueryInput,
  type ProductIdParamInput,
} from '../inventory/inventory.validation.js';

// -----------------------------------------------------------------------------
// Shared building blocks
// -----------------------------------------------------------------------------

const uuid = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const uniqueUuidArray = (label: string, max: number) =>
  z
    .array(uuid(label), { message: `${label}s must be an array` })
    .max(max, `No more than ${max} ${label.toLowerCase()}s are allowed`)
    .refine((ids) => new Set(ids).size === ids.length, `${label}s must not contain duplicates`);

const text = (label: string, max: number, min = 1) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .min(min, min === 1 ? `${label} cannot be empty` : `${label} must be at least ${min} characters`)
    .max(max, `${label} cannot exceed ${max} characters`);

const booleanQuery = (label: string) =>
  z
    .enum(['true', 'false'], { message: `${label} must be true or false` })
    .transform((value) => value === 'true');

const paginationFields = {
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
};

const searchField = text('Search', 100).optional();

const atLeastOneField = <T extends Record<string, unknown>>(data: T) =>
  Object.values(data).some((value) => value !== undefined);

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];

export const idParamSchema = z.object({ id: uuid('ID') });

export type IdParamInput = z.infer<typeof idParamSchema>;

// -----------------------------------------------------------------------------
// Products
// -----------------------------------------------------------------------------

export const productListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  status: z.enum(enumValues(ProductStatus)).optional(),
  brandId: uuid('Brand ID').optional(),
  categoryId: uuid('Category ID').optional(),
  ...intelligenceListFilters,
  includeDeleted: booleanQuery('includeDeleted').default(false),
});

export type ProductListQueryInput = z.infer<typeof productListQuerySchema>;

/**
 * Products are owned by INBUCO. Only the local enrichment below is editable; ERP fields
 * (name, sku, barcode, price, brand, categories, images, status) are rejected by the strict schema.
 */
export const updateProductSchema = z
  .strictObject({
    howToUse: text('How to use', 20_000).nullable().optional(),
    ingredients: text('Ingredients', 20_000).nullable().optional(),
    keyIngredient: text('Key ingredient', 100).nullable().optional(),
    isFeatured: z.boolean().optional(),
    tags: z
      .array(text('Tag', 60), { message: 'Tags must be an array' })
      .max(30, 'No more than 30 tags are allowed')
      .refine((tags) => new Set(tags.map((t) => t.toLowerCase())).size === tags.length, 'Tags must not contain duplicates')
      .optional(),
    skinTypeIds: uniqueUuidArray('Skin type ID', 20).optional(),
    skinConcernIds: uniqueUuidArray('Skin concern ID', 20).optional(),
    beautyGoalIds: uniqueUuidArray('Beauty goal ID', 20).optional(),
  })
  .refine(atLeastOneField, { message: 'At least one field must be provided for product update' });

export type UpdateProductBodyInput = z.infer<typeof updateProductSchema>;

// -----------------------------------------------------------------------------
// Categories
// -----------------------------------------------------------------------------

export const categoryListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  parentId: uuid('Parent ID').optional(),
  isActive: booleanQuery('isActive').optional(),
});

export type CategoryListQueryInput = z.infer<typeof categoryListQuerySchema>;

// -----------------------------------------------------------------------------
// Brands
// -----------------------------------------------------------------------------

export const brandListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  isActive: booleanQuery('isActive').optional(),
});

export type BrandListQueryInput = z.infer<typeof brandListQuerySchema>;

// -----------------------------------------------------------------------------
// Orders
// -----------------------------------------------------------------------------

export const ADMIN_ORDER_TARGET_STATUSES = [
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.PICKED_UP,
  OrderStatus.OUT_FOR_DELIVERY,
  OrderStatus.DELIVERED,
  OrderStatus.CANCELLED,
] as const;

export const adminOrderStatusSchema = z
  .object({
    status: z.enum(ADMIN_ORDER_TARGET_STATUSES, {
      message: `Status must be one of: ${ADMIN_ORDER_TARGET_STATUSES.join(', ')}`,
    }),
    note: text('Note', 255).optional(),
    /** Policy ground of a cancellation (required when status is CANCELLED, ignored otherwise is refused). */
    reasonCode: z
      .enum(ADMIN_CANCEL_REASON_CODES, { message: `Reason code must be one of: ${ADMIN_CANCEL_REASON_CODES.join(', ')}` })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.status === OrderStatus.CANCELLED && !data.reasonCode) {
      ctx.addIssue({ code: 'custom', path: ['reasonCode'], message: 'Reason code is required to cancel an order' });
    }
    if (data.status !== OrderStatus.CANCELLED && data.reasonCode) {
      ctx.addIssue({ code: 'custom', path: ['reasonCode'], message: 'Reason code applies to cancellation only' });
    }
  });

export type AdminOrderStatusBodyInput = z.infer<typeof adminOrderStatusSchema>;

// -----------------------------------------------------------------------------
// Users
// -----------------------------------------------------------------------------

export const USER_ROLE_STAFF = 'STAFF';

export const userListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  status: z.enum(enumValues(UserStatus)).optional(),
  /** `STAFF` lists ADMIN and SUPER_ADMIN accounts together. */
  role: z.enum([...enumValues(UserRole), USER_ROLE_STAFF]).default(UserRole.CUSTOMER),
});

export type UserListQueryInput = z.infer<typeof userListQuerySchema>;

export const userStatusSchema = z.object({
  status: z.enum(enumValues(UserStatus), { message: 'Status must be ACTIVE or SUSPENDED' }),
});

export type UserStatusBodyInput = z.infer<typeof userStatusSchema>;

// -----------------------------------------------------------------------------
// Inventory
// -----------------------------------------------------------------------------

export const INVENTORY_STOCK_FILTERS = ['low', 'out'] as const;

export type InventoryStockFilter = (typeof INVENTORY_STOCK_FILTERS)[number];

export const inventoryListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  lowStock: booleanQuery('lowStock').optional(),
  stockStatus: z
    .enum(INVENTORY_STOCK_FILTERS, { message: `Stock status must be one of: ${INVENTORY_STOCK_FILTERS.join(', ')}` })
    .optional(),
});

export type InventoryListQueryInput = z.infer<typeof inventoryListQuerySchema>;

// -----------------------------------------------------------------------------
// Reviews
// -----------------------------------------------------------------------------

export const reviewListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  status: z.enum(enumValues(ReviewStatus)).optional(),
  productId: uuid('Product ID').optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
});

export type ReviewListQueryInput = z.infer<typeof reviewListQuerySchema>;

export const reviewStatusSchema = z.object({
  status: z.enum(enumValues(ReviewStatus), { message: 'Status must be PUBLISHED or HIDDEN' }),
});

export type ReviewStatusBodyInput = z.infer<typeof reviewStatusSchema>;

// -----------------------------------------------------------------------------
// Abandoned carts
// -----------------------------------------------------------------------------

/** `search` matches the customer's name, phone or email, like the users list. */
export const abandonedCartListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
});

export type AbandonedCartListQueryInput = z.infer<typeof abandonedCartListQuerySchema>;

// -----------------------------------------------------------------------------
// Analytics
// -----------------------------------------------------------------------------

export const analyticsQuerySchema = z
  .object({
    from: z.coerce.date({ message: 'From must be a valid date' }).optional(),
    to: z.coerce.date({ message: 'To must be a valid date' }).optional(),
    top: z.coerce.number().int().min(1).max(50).default(10),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'From must be before To',
    path: ['from'],
  });

export type AnalyticsQueryInput = z.infer<typeof analyticsQuerySchema>;

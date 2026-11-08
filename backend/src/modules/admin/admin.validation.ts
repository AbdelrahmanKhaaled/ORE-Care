import { z } from 'zod';

import {
  OrderStatus,
  ProductStatus,
  ReviewStatus,
  SizeUnit,
  UserRole,
  UserStatus,
} from '../../generated/prisma/enums.js';

export { adminOrderListQuerySchema, type AdminOrderListQueryInput } from '../orders/orders.validation.js';
export {
  movementListQuerySchema,
  stockAdjustmentSchema,
  variantIdParamSchema,
  type MovementListQueryInput,
  type StockAdjustmentBodyInput,
  type VariantIdParamInput,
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

const slug = (max: number) =>
  z
    .string({ message: 'Slug must be a string' })
    .trim()
    .min(1, 'Slug cannot be empty')
    .max(max, `Slug cannot exceed ${max} characters`)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers and single hyphens');

const text = (label: string, max: number, min = 1) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .min(min, min === 1 ? `${label} cannot be empty` : `${label} must be at least ${min} characters`)
    .max(max, `${label} cannot exceed ${max} characters`);

const httpUrl = (label: string, max = 500) =>
  z
    .string({ message: `${label} must be a string` })
    .trim()
    .max(max, `${label} cannot exceed ${max} characters`)
    .pipe(z.url({ protocol: /^https?$/, message: `${label} must be a valid http(s) URL` }));

const money = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .positive(`${label} must be greater than 0`)
    .max(9_999_999_999.99, `${label} is too large`)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, `${label} can have at most 2 decimals`);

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
  includeDeleted: booleanQuery('includeDeleted').default(false),
});

export type ProductListQueryInput = z.infer<typeof productListQuerySchema>;

const variantFields = {
  sku: z
    .string({ message: 'SKU is required' })
    .trim()
    .min(1, 'SKU cannot be empty')
    .max(64, 'SKU cannot exceed 64 characters')
    .regex(/^[A-Za-z0-9._-]+$/, 'SKU may contain letters, numbers, dots, underscores and hyphens'),
  sizeValue: z.number().positive('Size must be greater than 0').max(999_999.99).nullable().optional(),
  sizeUnit: z.enum(enumValues(SizeUnit)).nullable().optional(),
  price: money('Price'),
  compareAtPrice: money('Compare-at price').nullable().optional(),
  discountType: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']).nullable().optional(),
  discountValue: z.number().positive('Discount value must be greater than 0').max(999_999.99).nullable().optional(),
  discountStartDate: z.coerce.date().nullable().optional(),
  discountEndDate: z.coerce.date().nullable().optional(),
  isActive: z.boolean().optional(),
};

const compareAtAbovePrice = (v: { price?: number; compareAtPrice?: number | null }) =>
  v.compareAtPrice === undefined || v.compareAtPrice === null || v.price === undefined || v.compareAtPrice > v.price;

const validDiscountDates = (v: { discountStartDate?: Date | null; discountEndDate?: Date | null }) =>
  !v.discountStartDate || !v.discountEndDate || v.discountEndDate >= v.discountStartDate;

const validDiscountPercentage = (v: { discountType?: 'PERCENTAGE' | 'FIXED_AMOUNT' | null; discountValue?: number | null }) =>
  v.discountType !== 'PERCENTAGE' || v.discountValue === undefined || v.discountValue === null || (v.discountValue > 0 && v.discountValue < 100);

const variantSchema = z
  .object(variantFields)
  .refine(compareAtAbovePrice, { message: 'Compare-at price must be greater than price', path: ['compareAtPrice'] })
  .refine(validDiscountDates, { message: 'Discount end date must be after start date', path: ['discountEndDate'] })
  .refine(validDiscountPercentage, { message: 'Percentage discount must be between 1 and 99', path: ['discountValue'] });

const variantUpsertSchema = z
  .object({ id: uuid('Variant ID').optional(), ...variantFields })
  .refine(compareAtAbovePrice, { message: 'Compare-at price must be greater than price', path: ['compareAtPrice'] })
  .refine(validDiscountDates, { message: 'Discount end date must be after start date', path: ['discountEndDate'] })
  .refine(validDiscountPercentage, { message: 'Percentage discount must be between 1 and 99', path: ['discountValue'] });

const uniqueSkus = (variants: Array<{ sku: string }>) =>
  new Set(variants.map((v) => v.sku.toLowerCase())).size === variants.length;

const imageSchema = z.object({
  url: httpUrl('Image URL'),
  altText: text('Alt text', 255).nullable().optional(),
  isPrimary: z.boolean().optional(),
});

const imagesField = z
  .array(imageSchema)
  .max(10, 'No more than 10 images are allowed')
  .refine((images) => images.filter((i) => i.isPrimary).length <= 1, 'Only one image can be primary');

const productFields = {
  brandId: uuid('Brand ID'),
  name: text('Name', 200, 2),
  slug: slug(220).optional(),
  shortDescription: text('Short description', 500).nullable().optional(),
  description: text('Description', 20_000).nullable().optional(),
  howToUse: text('How to use', 20_000).nullable().optional(),
  ingredients: text('Ingredients', 20_000).nullable().optional(),
  keyIngredient: text('Key ingredient', 100).nullable().optional(),
  status: z.enum(enumValues(ProductStatus)).optional(),
  isFeatured: z.boolean().optional(),
  categoryIds: uniqueUuidArray('Category ID', 20).optional(),
  skinTypeIds: uniqueUuidArray('Skin type ID', 20).optional(),
  skinConcernIds: uniqueUuidArray('Skin concern ID', 20).optional(),
  beautyGoalIds: uniqueUuidArray('Beauty goal ID', 20).optional(),
  images: imagesField.optional(),
};

export const createProductSchema = z.object({
  ...productFields,
  variants: z
    .array(variantSchema)
    .min(1, 'At least one variant is required')
    .max(50, 'No more than 50 variants are allowed')
    .refine(uniqueSkus, 'Variant SKUs must be unique'),
});

export type CreateProductBodyInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z
  .object({
    brandId: productFields.brandId.optional(),
    name: productFields.name.optional(),
    slug: productFields.slug,
    shortDescription: productFields.shortDescription,
    description: productFields.description,
    howToUse: productFields.howToUse,
    ingredients: productFields.ingredients,
    keyIngredient: productFields.keyIngredient,
    status: productFields.status,
    isFeatured: productFields.isFeatured,
    categoryIds: productFields.categoryIds,
    skinTypeIds: productFields.skinTypeIds,
    skinConcernIds: productFields.skinConcernIds,
    beautyGoalIds: productFields.beautyGoalIds,
    images: productFields.images,
    variants: z
      .array(variantUpsertSchema)
      .min(1, 'At least one variant is required')
      .max(50, 'No more than 50 variants are allowed')
      .refine(uniqueSkus, 'Variant SKUs must be unique')
      .refine((variants) => {
        const ids = variants.flatMap((v) => (v.id ? [v.id] : []));
        return new Set(ids).size === ids.length;
      }, 'Variant IDs must be unique')
      .optional(),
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

const categoryFields = {
  name: text('Name', 100, 2),
  slug: slug(120).optional(),
  parentId: uuid('Parent ID').nullable().optional(),
  description: text('Description', 500).nullable().optional(),
  imageUrl: httpUrl('Image URL').nullable().optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().optional(),
};

export const createCategorySchema = z.object(categoryFields);

export type CreateCategoryBodyInput = z.infer<typeof createCategorySchema>;

export const updateCategorySchema = z
  .object({ ...categoryFields, name: categoryFields.name.optional() })
  .refine(atLeastOneField, { message: 'At least one field must be provided for category update' });

export type UpdateCategoryBodyInput = z.infer<typeof updateCategorySchema>;

// -----------------------------------------------------------------------------
// Brands
// -----------------------------------------------------------------------------

export const brandListQuerySchema = z.object({
  ...paginationFields,
  search: searchField,
  isActive: booleanQuery('isActive').optional(),
});

export type BrandListQueryInput = z.infer<typeof brandListQuerySchema>;

const brandFields = {
  name: text('Name', 100, 2),
  slug: slug(120).optional(),
  logoUrl: httpUrl('Logo URL').nullable().optional(),
  bannerUrl: httpUrl('Banner URL').nullable().optional(),
  tagline: text('Tagline', 255).nullable().optional(),
  description: text('Description', 5_000).nullable().optional(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().optional(),
};

export const createBrandSchema = z.object(brandFields);

export type CreateBrandBodyInput = z.infer<typeof createBrandSchema>;

export const updateBrandSchema = z
  .object({ ...brandFields, name: brandFields.name.optional() })
  .refine(atLeastOneField, { message: 'At least one field must be provided for brand update' });

export type UpdateBrandBodyInput = z.infer<typeof updateBrandSchema>;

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

export const adminOrderStatusSchema = z.object({
  status: z.enum(ADMIN_ORDER_TARGET_STATUSES, {
    message: `Status must be one of: ${ADMIN_ORDER_TARGET_STATUSES.join(', ')}`,
  }),
  note: text('Note', 255).optional(),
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

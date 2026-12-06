import { z } from 'zod';

/**
 * INBUCO storefront contract (see the INBUCO Postman collection). Only fields documented by INBUCO are modelled;
 * unknown fields are ignored, never stored. Item schemas are validated one record at a time so a single malformed
 * record is reported and skipped instead of aborting a whole page.
 */
const text = (max: number) => z.string().trim().max(max);
const nullableText = (max: number) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), text(max).nullable().optional());
const isoDate = z.iso.datetime({ offset: true });
const quantity = z.number().int().transform((n) => Math.max(0, n));

export const storeSchema = z.object({
  id: text(191).min(1),
  name: text(200).min(1),
  currency: z.string().trim().length(3),
  pricesIncludeVat: z.boolean(),
});

export const branchSchema = z
  .object({
    id: text(191).min(1),
    code: nullableText(64),
    nameAr: nullableText(200),
    nameEn: nullableText(200),
    isDefault: z.boolean().optional().default(false),
    address: nullableText(255),
    district: nullableText(120),
    city: nullableText(120),
    phone: nullableText(40),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
  })
  .refine((b) => Boolean(b.nameEn || b.nameAr || b.code), { message: 'branch has no name or code' });

export const categorySchema = z
  .object({
    id: text(191).min(1),
    code: nullableText(64),
    nameAr: nullableText(200),
    nameEn: nullableText(200),
    descriptionAr: nullableText(5000),
    descriptionEn: nullableText(5000),
    imageUrl: nullableText(500),
    parentId: nullableText(191),
    active: z.boolean(),
    updatedAt: isoDate.nullable().optional(),
  })
  .refine((c) => Boolean(c.nameEn || c.nameAr), { message: 'category has no name' });

export const branchStockSchema = z.object({ branchId: text(191).min(1), available: quantity });

export const productSchema = z
  .object({
    id: text(191).min(1),
    sku: nullableText(64),
    barcode: nullableText(64),
    nameAr: nullableText(200),
    nameEn: nullableText(200),
    descriptionAr: nullableText(100_000),
    descriptionEn: nullableText(100_000),
    brand: nullableText(100),
    categoryId: nullableText(191),
    tags: z.array(z.unknown()).nullable().optional(),
    imageUrl: nullableText(500),
    images: z.array(z.unknown()).nullable().optional(),
    fields: z.array(z.unknown()).nullable().optional(),
    price: z.number().nonnegative().max(9_999_999_999),
    salePrice: z.number().nonnegative().max(9_999_999_999).nullable().optional(),
    compareAtPrice: z.number().nonnegative().max(9_999_999_999).nullable().optional(),
    onSale: z.boolean().nullable().optional(),
    currency: z.string().trim().length(3).optional(),
    pricesIncludeVat: z.boolean().optional(),
    vatRate: z.number().min(0).max(999).nullable().optional(),
    available: quantity,
    branches: z.array(branchStockSchema).optional().default([]),
    active: z.boolean(),
    updatedAt: isoDate,
  })
  .refine((p) => Boolean(p.nameEn || p.nameAr), { message: 'product has no name' });

export const stockItemSchema = z.object({
  id: text(191).min(1),
  sku: nullableText(64),
  price: z.number().nonnegative().max(9_999_999_999),
  available: quantity,
  branches: z.array(branchStockSchema).optional().default([]),
  active: z.boolean(),
});

export const pageEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
  page: z.number().int().positive().optional(),
  pageSize: z.number().int().positive().optional(),
  total: z.number().int().nonnegative(),
  serverTime: isoDate,
});

/** Categories envelope: page/total/serverTime are optional because the list is documented as a single response. */
export const categoriesEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
  page: z.number().int().positive().optional(),
  // INBUCO answers an empty list with pageSize 0.
  pageSize: z.number().int().nonnegative().optional(),
  total: z.number().int().nonnegative().optional(),
  serverTime: isoDate.optional(),
});

export const branchesEnvelopeSchema = z.array(z.unknown());

export type InbucoStore = z.infer<typeof storeSchema>;
export type InbucoBranch = z.infer<typeof branchSchema>;
export type InbucoCategory = z.infer<typeof categorySchema>;
export type InbucoProduct = z.infer<typeof productSchema>;
export type InbucoStockItem = z.infer<typeof stockItemSchema>;

/** Validated records plus the identifiers of records that failed validation (so they are never mistaken for "missing"). */
export interface ValidatedList<T> {
  items: T[];
  invalid: { id: string | null; reason: string }[];
  /** ids of every record INBUCO returned, valid or not. */
  seenIds: Set<string>;
}

export interface FetchedPages<T> extends ValidatedList<T> {
  /** serverTime of the FIRST page: the safe next `updatedSince` checkpoint. */
  firstServerTime: string;
  total: number;
}

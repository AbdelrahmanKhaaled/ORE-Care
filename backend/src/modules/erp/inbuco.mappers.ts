import { createHash } from 'node:crypto';

import { Prisma } from '../../generated/prisma/client.js';

import type { InbucoBranch, InbucoCategory, InbucoProduct, InbucoStockItem } from './inbuco.types.js';

/** Brand identity: NFKC, trimmed, whitespace collapsed, lower-cased. "  Brand  X" and "brand x" are the same brand. */
export function normalizeBrandName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Display form of a brand name: trimmed with collapsed whitespace, original casing kept. */
export function cleanBrandName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function slugify(value: string, max = 150): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

export function shortHash(value: string): string {
  return createHash('sha1').update(value).digest('hex').slice(0, 8);
}

/** Stable, unique slug for an ERP record: readable ASCII part (when one exists) + a hash of the ERP id. */
export function erpSlug(readable: string | null | undefined, fallback: string, erpId: string, max: number): string {
  const base = slugify(readable ?? '', max - 9) || fallback;
  return `${base}-${shortHash(erpId)}`.slice(0, max);
}

export const displayName = (nameEn: string | null | undefined, nameAr: string | null | undefined): string =>
  (nameEn || nameAr || '').trim();

export function mapBranch(branch: InbucoBranch) {
  return {
    code: branch.code ?? null,
    name: (displayName(branch.nameEn, branch.nameAr) || branch.code || branch.id).slice(0, 200),
    nameAr: branch.nameAr ?? null,
    nameEn: branch.nameEn ?? null,
    addressLine: branch.address ?? null,
    district: branch.district ?? null,
    city: branch.city ?? null,
    phone: branch.phone ?? null,
    latitude: branch.latitude ?? null,
    longitude: branch.longitude ?? null,
  };
}

export function mapCategory(category: InbucoCategory) {
  return {
    erpCode: category.code ?? null,
    name: displayName(category.nameEn, category.nameAr).slice(0, 200),
    nameAr: category.nameAr ?? null,
    nameEn: category.nameEn ?? null,
    description: (category.descriptionEn ?? category.descriptionAr)?.slice(0, 500) ?? null,
    descriptionAr: category.descriptionAr ?? null,
    descriptionEn: category.descriptionEn ?? null,
    imageUrl: category.imageUrl ?? null,
    isActive: category.active,
    erpUpdatedAt: category.updatedAt ? new Date(category.updatedAt) : null,
  };
}

/**
 * INBUCO sale / compare-at prices and the onSale flag. A field INBUCO did not send (undefined) leaves the stored value
 * untouched; an explicit null clears it. Nothing is computed locally.
 */
export function mapOptionalPricing(product: InbucoProduct) {
  return {
    ...(product.salePrice !== undefined && { salePrice: product.salePrice }),
    ...(product.compareAtPrice !== undefined && { compareAtPrice: product.compareAtPrice }),
    ...(product.onSale !== undefined && { erpOnSale: product.onSale }),
  };
}

/** Raw INBUCO tags/images/fields, stored as received so no data is lost (individual values are not interpreted). */
export function mapRawCustomData(product: InbucoProduct) {
  return {
    ...(product.tags !== undefined && { erpTags: (product.tags ?? Prisma.DbNull) as Prisma.InputJsonValue }),
    ...(product.images !== undefined && { erpImages: (product.images ?? Prisma.DbNull) as Prisma.InputJsonValue }),
    ...(product.fields !== undefined && { erpFields: (product.fields ?? Prisma.DbNull) as Prisma.InputJsonValue }),
  };
}

/**
 * Catalog fields owned by INBUCO. `price` is stored raw in `erpPrice` and mapped to `regularPrice` (the unit price INBUCO
 * sells at; whether it is a regular or a sale price is unconfirmed and flagged in the integration docs).
 */
export function mapProductFields(product: InbucoProduct) {
  return {
    name: displayName(product.nameEn, product.nameAr).slice(0, 200),
    nameAr: product.nameAr ?? null,
    nameEn: product.nameEn ?? null,
    description: product.descriptionEn ?? product.descriptionAr ?? null,
    descriptionAr: product.descriptionAr ?? null,
    descriptionEn: product.descriptionEn ?? null,
    barcode: product.barcode ?? null,
    erpPrice: product.price,
    regularPrice: product.price,
    ...mapOptionalPricing(product),
    ...mapRawCustomData(product),
    ...(product.currency && { currency: product.currency.toUpperCase() }),
    ...(product.pricesIncludeVat !== undefined && { pricesIncludeVat: product.pricesIncludeVat }),
    vatRate: product.vatRate ?? null,
    erpUpdatedAt: new Date(product.updatedAt),
  };
}

/** Normalised stock shared by the product and stock endpoints. */
export function mapStock(item: Pick<InbucoProduct | InbucoStockItem, 'available' | 'branches'>) {
  return { available: item.available, branches: item.branches };
}

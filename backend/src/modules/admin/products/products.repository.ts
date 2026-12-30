import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';
import { intelligenceListWhere, replacedConcernsWhere } from '../../product-intelligence/product-intelligence.repository.js';
import type { IntelligenceListFilters } from '../../product-intelligence/product-intelligence.validation.js';

export type AdminDbClient = PrismaClient | Prisma.TransactionClient;

const inventorySelect = { erpAvailable: true, reservedQuantity: true, lowStockThreshold: true } as const;

const productSummarySelect = {
  id: true,
  erpExternalId: true,
  name: true,
  nameAr: true,
  nameEn: true,
  slug: true,
  sku: true,
  barcode: true,
  status: true,
  isFeatured: true,
  regularPrice: true,
  salePrice: true,
  compareAtPrice: true,
  currency: true,
  erpUpdatedAt: true,
  erpSyncedAt: true,
  ratingAvg: true,
  ratingCount: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  brand: { select: { id: true, name: true } },
  images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
  inventory: { select: inventorySelect },
  categories: { select: { category: { select: { id: true, name: true } } } },
} satisfies Prisma.ProductSelect;

const labelSelect = { id: true, code: true, name: true } satisfies Prisma.SkinTypeSelect;

const productDetailSelect = {
  ...productSummarySelect,
  shortDescription: true,
  description: true,
  descriptionAr: true,
  descriptionEn: true,
  erpPrice: true,
  pricesIncludeVat: true,
  vatRate: true,
  sizeValue: true,
  sizeUnit: true,
  howToUse: true,
  ingredients: true,
  keyIngredient: true,
  images: {
    select: { id: true, url: true, altText: true, sortOrder: true, isPrimary: true },
    orderBy: [{ sortOrder: 'asc' }],
  },
  categories: { select: { category: { select: { id: true, name: true, slug: true } } } },
  tags: { select: { tag: { select: { id: true, name: true, slug: true } } } },
  skinTypes: { select: { skinType: { select: labelSelect } } },
  // Merged concerns are represented by their canonical option, which every such product also carries.
  skinConcerns: { where: { skinConcern: { canonicalId: null } }, select: { skinConcern: { select: labelSelect } } },
  beautyGoals: { select: { beautyGoal: { select: labelSelect } } },
  branchStock: {
    select: { branchId: true, erpAvailable: true, branch: { select: { name: true } } },
    orderBy: [{ branch: { name: 'asc' } }],
  },
} satisfies Prisma.ProductSelect;

export type AdminProductSummaryRecord = Prisma.ProductGetPayload<{ select: typeof productSummarySelect }>;
export type AdminProductDetailRecord = Prisma.ProductGetPayload<{ select: typeof productDetailSelect }>;

export interface ProductListFilters {
  skip: number;
  take: number;
  search?: string;
  status?: Prisma.ProductWhereInput['status'];
  brandId?: string;
  categoryId?: string;
  includeDeleted: boolean;
  intelligence?: IntelligenceListFilters;
}

/** Local enrichment columns: the only product scalars the admin may write. */
export interface ProductEnrichmentData {
  howToUse?: string | null;
  ingredients?: string | null;
  keyIngredient?: string | null;
  isFeatured?: boolean;
}

/** The filters of the product list, shared with the catalogue export so that both contain the same products. */
export function productListWhere(filters: Omit<ProductListFilters, 'skip' | 'take'>): Prisma.ProductWhereInput {
  const intelligence = intelligenceListWhere(filters.intelligence ?? {});
  return {
    ...(intelligence.length > 0 && { AND: intelligence }),
    ...(!filters.includeDeleted && { deletedAt: null }),
    ...(filters.status !== undefined && { status: filters.status }),
    ...(filters.brandId !== undefined && { brandId: filters.brandId }),
    ...(filters.categoryId !== undefined && { categories: { some: { categoryId: filters.categoryId } } }),
    ...(filters.search !== undefined && {
      OR: [
        { name: { contains: filters.search } },
        { nameAr: { contains: filters.search } },
        { nameEn: { contains: filters.search } },
        { slug: { contains: filters.search } },
        { sku: { contains: filters.search } },
        { barcode: { contains: filters.search } },
        { erpExternalId: { contains: filters.search } },
      ],
    }),
  };
}

export class AdminProductsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  async listProducts(filters: ProductListFilters): Promise<{ items: AdminProductSummaryRecord[]; total: number }> {
    const where = productListWhere(filters);

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: productSummarySelect,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total };
  }

  async getProductById(id: string, db: AdminDbClient = this.prisma): Promise<AdminProductDetailRecord | null> {
    return db.product.findUnique({ where: { id }, select: productDetailSelect });
  }

  // ---- reference checks ----

  async findExistingSkinTypeIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.skinType.findMany({ where: { id: { in: ids } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  /** Maps each existing concern id to the option to store: itself, or the one it was merged into. */
  async findCanonicalConcernIds(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.skinConcern.findMany({
      where: { id: { in: ids } },
      select: { id: true, canonicalId: true },
    });
    return new Map(rows.map((r) => [r.id, r.canonicalId ?? r.id]));
  }

  async findExistingBeautyGoalIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.beautyGoal.findMany({ where: { id: { in: ids } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  // ---- writes (local enrichment only) ----

  async updateEnrichment(id: string, data: ProductEnrichmentData, db: AdminDbClient = this.prisma): Promise<void> {
    await db.product.update({ where: { id }, data, select: { id: true } });
  }

  async replaceSkinTypes(productId: string, skinTypeIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productSkinType.deleteMany({ where: { productId } });
    if (skinTypeIds.length > 0) {
      await db.productSkinType.createMany({ data: skinTypeIds.map((skinTypeId) => ({ productId, skinTypeId })) });
    }
  }

  async replaceSkinConcerns(productId: string, concernIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productSkinConcern.deleteMany({ where: replacedConcernsWhere(productId, concernIds) });
    if (concernIds.length > 0) {
      await db.productSkinConcern.createMany({
        data: concernIds.map((skinConcernId) => ({ productId, skinConcernId })),
      });
    }
  }

  async replaceBeautyGoals(productId: string, goalIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productBeautyGoal.deleteMany({ where: { productId } });
    if (goalIds.length > 0) {
      await db.productBeautyGoal.createMany({ data: goalIds.map((beautyGoalId) => ({ productId, beautyGoalId })) });
    }
  }

  /** Replaces the product's tags, creating missing tags by slug. */
  async replaceTags(
    productId: string,
    tags: Array<{ id: string; name: string; slug: string }>,
    db: AdminDbClient = this.prisma,
  ): Promise<void> {
    const tagIds: string[] = [];
    for (const tag of tags) {
      const row = await db.tag.upsert({
        where: { slug: tag.slug },
        create: { id: tag.id, name: tag.name, slug: tag.slug },
        update: {},
        select: { id: true },
      });
      tagIds.push(row.id);
    }
    await db.productTag.deleteMany({ where: { productId } });
    if (tagIds.length > 0) {
      await db.productTag.createMany({ data: tagIds.map((tagId) => ({ productId, tagId })) });
    }
  }
}

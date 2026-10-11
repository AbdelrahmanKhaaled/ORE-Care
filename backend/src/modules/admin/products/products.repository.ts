import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';

export type AdminDbClient = PrismaClient | Prisma.TransactionClient;

const productSummarySelect = {
  id: true,
  name: true,
  slug: true,
  status: true,
  isFeatured: true,
  ratingAvg: true,
  ratingCount: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  brand: { select: { id: true, name: true } },
  images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
  variants: {
    select: { sku: true, price: true, isActive: true, inventory: { select: { quantityOnHand: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  categories: { select: { category: { select: { id: true, name: true } } } },
} satisfies Prisma.ProductSelect;

const labelSelect = { id: true, code: true, name: true } satisfies Prisma.SkinTypeSelect;

const productDetailSelect = {
  ...productSummarySelect,
  shortDescription: true,
  description: true,
  howToUse: true,
  ingredients: true,
  keyIngredient: true,
  images: {
    select: { id: true, url: true, altText: true, sortOrder: true, isPrimary: true },
    orderBy: [{ sortOrder: 'asc' }],
  },
  variants: {
    select: {
      id: true,
      sku: true,
      sizeValue: true,
      sizeUnit: true,
      price: true,
      compareAtPrice: true,
      discountType: true,
      discountValue: true,
      discountStartDate: true,
      discountEndDate: true,
      isActive: true,
      inventory: { select: { quantityOnHand: true } },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  categories: { select: { category: { select: { id: true, name: true, slug: true } } } },
  skinTypes: { select: { skinType: { select: labelSelect } } },
  skinConcerns: { select: { skinConcern: { select: labelSelect } } },
  beautyGoals: { select: { beautyGoal: { select: labelSelect } } },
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
}

export interface ProductScalarData {
  brandId?: string;
  name?: string;
  slug?: string;
  shortDescription?: string | null;
  description?: string | null;
  howToUse?: string | null;
  ingredients?: string | null;
  keyIngredient?: string | null;
  status?: Prisma.ProductUncheckedCreateInput['status'];
  isFeatured?: boolean;
  publishedAt?: Date | null;
  deletedAt?: Date | null;
}

export interface VariantData {
  sku: string;
  sizeValue?: number | null;
  sizeUnit?: Prisma.ProductVariantUncheckedCreateInput['sizeUnit'];
  price: number;
  compareAtPrice?: number | null;
  discountType?: 'PERCENTAGE' | 'FIXED_AMOUNT' | null;
  discountValue?: number | null;
  discountStartDate?: Date | null;
  discountEndDate?: Date | null;
  isActive?: boolean;
}

export interface ImageData {
  url: string;
  altText?: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

export class AdminProductsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  async listProducts(filters: ProductListFilters): Promise<{ items: AdminProductSummaryRecord[]; total: number }> {
    const where: Prisma.ProductWhereInput = {
      ...(!filters.includeDeleted && { deletedAt: null }),
      ...(filters.status !== undefined && { status: filters.status }),
      ...(filters.brandId !== undefined && { brandId: filters.brandId }),
      ...(filters.categoryId !== undefined && { categories: { some: { categoryId: filters.categoryId } } }),
      ...(filters.search !== undefined && {
        OR: [
          { name: { contains: filters.search } },
          { slug: { contains: filters.search } },
          { variants: { some: { sku: { contains: filters.search } } } },
        ],
      }),
    };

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

  async findBrand(id: string): Promise<{ id: string; deletedAt: Date | null } | null> {
    return this.prisma.brand.findUnique({ where: { id }, select: { id: true, deletedAt: true } });
  }

  async findExistingCategoryIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.category.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async findExistingSkinTypeIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.skinType.findMany({ where: { id: { in: ids } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async findExistingSkinConcernIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.skinConcern.findMany({ where: { id: { in: ids } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async findExistingBeautyGoalIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.beautyGoal.findMany({ where: { id: { in: ids } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async findProductBySlug(slug: string): Promise<{ id: string } | null> {
    return this.prisma.product.findUnique({ where: { slug }, select: { id: true } });
  }

  async findVariantsBySkus(skus: string[]): Promise<Array<{ id: string; sku: string; productId: string }>> {
    if (skus.length === 0) return [];
    return this.prisma.productVariant.findMany({
      where: { sku: { in: skus } },
      select: { id: true, sku: true, productId: true },
    });
  }

  // ---- writes ----

  async createProduct(
    data: ProductScalarData & { id: string; brandId: string; name: string; slug: string },
    db: AdminDbClient = this.prisma,
  ): Promise<void> {
    await db.product.create({ data, select: { id: true } });
  }

  async updateProduct(id: string, data: ProductScalarData, db: AdminDbClient = this.prisma): Promise<void> {
    await db.product.update({ where: { id }, data, select: { id: true } });
  }

  async replaceCategories(productId: string, categoryIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productCategory.deleteMany({ where: { productId } });
    if (categoryIds.length > 0) {
      await db.productCategory.createMany({ data: categoryIds.map((categoryId) => ({ productId, categoryId })) });
    }
  }

  async replaceSkinTypes(productId: string, skinTypeIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productSkinType.deleteMany({ where: { productId } });
    if (skinTypeIds.length > 0) {
      await db.productSkinType.createMany({ data: skinTypeIds.map((skinTypeId) => ({ productId, skinTypeId })) });
    }
  }

  async replaceSkinConcerns(productId: string, concernIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productSkinConcern.deleteMany({ where: { productId } });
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

  async replaceImages(
    productId: string,
    images: Array<ImageData & { id: string }>,
    db: AdminDbClient = this.prisma,
  ): Promise<void> {
    await db.productImage.deleteMany({ where: { productId } });
    if (images.length > 0) {
      await db.productImage.createMany({ data: images.map((image) => ({ ...image, productId })) });
    }
  }

  async createVariants(
    productId: string,
    variants: Array<VariantData & { id: string }>,
    db: AdminDbClient = this.prisma,
  ): Promise<void> {
    if (variants.length === 0) return;
    await db.productVariant.createMany({ data: variants.map((variant) => ({ ...variant, productId })) });
  }

  async updateVariant(id: string, data: VariantData, db: AdminDbClient = this.prisma): Promise<void> {
    await db.productVariant.update({ where: { id }, data, select: { id: true } });
  }

  /** Deactivates the product's variants that are not in `keepIds` (never deletes: orders reference them). */
  async deactivateVariantsExcept(productId: string, keepIds: string[], db: AdminDbClient = this.prisma): Promise<void> {
    await db.productVariant.updateMany({
      where: { productId, id: { notIn: keepIds } },
      data: { isActive: false },
    });
  }
}

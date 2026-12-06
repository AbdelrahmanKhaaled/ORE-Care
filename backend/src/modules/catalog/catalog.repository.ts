import type {
  Brand,
  Category,
  Prisma,
  Product,
  ProductImage,
} from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { ProductListFilters, ProductSortOption } from './catalog.types.js';

export type CategoryWithRelations = Category & {
  children?: Category[];
  parent?: Category | null;
  _count?: {
    productCategories: number;
  };
};

export type BrandWithRelations = Brand & {
  _count?: {
    products: number;
  };
};

export type ProductInventorySnapshot = {
  erpAvailable: number;
  reservedQuantity: number;
  lowStockThreshold: number;
} | null;

export type ProductWithRelations = Product & {
  brand: Pick<Brand, 'id' | 'name' | 'slug' | 'logoUrl'> | null;
  categories: Array<{
    category: Pick<Category, 'id' | 'name' | 'nameAr' | 'nameEn' | 'slug'>;
  }>;
  images: ProductImage[];
  inventory?: ProductInventorySnapshot;
};

type TargetLabel = { id: string; code: string; name: string };

/** The product page also needs the skin profile the product targets. */
export type ProductDetailWithRelations = ProductWithRelations & {
  skinTypes?: Array<{ skinType: TargetLabel }>;
  skinConcerns?: Array<{ skinConcern: TargetLabel }>;
  beautyGoals?: Array<{ beautyGoal: TargetLabel }>;
};

const targetLabelSelect = { id: true, code: true, name: true } as const;

/** Only ACTIVE (in INBUCO) and not-deleted products are ever visible to customers. */
const visibleProductWhere = { status: 'ACTIVE', deletedAt: null } as const;

const productListInclude = {
  brand: {
    select: { id: true, name: true, slug: true, logoUrl: true },
  },
  categories: {
    include: {
      category: {
        select: { id: true, name: true, nameAr: true, nameEn: true, slug: true },
      },
    },
  },
  images: {
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
  },
  inventory: {
    select: { erpAvailable: true, reservedQuantity: true, lowStockThreshold: true },
  },
} satisfies Prisma.ProductInclude;

export class CatalogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Retrieves all active ERP categories (the whole hierarchy, flat) ordered by sortOrder and name.
   * The product count only includes products visible in the catalog.
   */
  async getCategories(): Promise<CategoryWithRelations[]> {
    return this.prisma.category.findMany({
      where: {
        isActive: true,
        deletedAt: null,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            productCategories: { where: { product: visibleProductWhere } },
          },
        },
      },
    }) as Promise<CategoryWithRelations[]>;
  }

  /**
   * Retrieves an active category by its slug, including active children and parent.
   */
  async getCategoryBySlug(slug: string): Promise<CategoryWithRelations | null> {
    return this.prisma.category.findFirst({
      where: {
        slug,
        isActive: true,
        deletedAt: null,
      },
      include: {
        parent: true,
        children: {
          where: {
            isActive: true,
            deletedAt: null,
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        },
        _count: {
          select: {
            productCategories: { where: { product: visibleProductWhere } },
          },
        },
      },
    }) as Promise<CategoryWithRelations | null>;
  }

  /**
   * Retrieves all active brands ordered by sortOrder and name.
   */
  async getBrands(): Promise<BrandWithRelations[]> {
    return this.prisma.brand.findMany({
      where: {
        isActive: true,
        deletedAt: null,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            products: { where: visibleProductWhere },
          },
        },
      },
    }) as Promise<BrandWithRelations[]>;
  }

  /**
   * Retrieves an active brand by its unique slug.
   */
  async getBrandBySlug(slug: string): Promise<BrandWithRelations | null> {
    return this.prisma.brand.findFirst({
      where: {
        slug,
        isActive: true,
        deletedAt: null,
      },
      include: {
        _count: {
          select: {
            products: { where: visibleProductWhere },
          },
        },
      },
    }) as Promise<BrandWithRelations | null>;
  }

  /**
   * Retrieves paginated products matching search and filtering criteria.
   */
  async getProducts(filters: ProductListFilters): Promise<{
    items: ProductWithRelations[];
    total: number;
  }> {
    const page = filters.page && filters.page > 0 ? filters.page : 1;
    const limit = filters.limit && filters.limit > 0 ? filters.limit : 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ProductWhereInput = { ...visibleProductWhere };

    if (filters.search) {
      const searchTerm = filters.search.trim();
      where.OR = [
        { name: { contains: searchTerm } },
        { nameAr: { contains: searchTerm } },
        { nameEn: { contains: searchTerm } },
        { sku: { contains: searchTerm } },
        { barcode: { contains: searchTerm } },
        { shortDescription: { contains: searchTerm } },
        { description: { contains: searchTerm } },
        { keyIngredient: { contains: searchTerm } },
      ];
    }

    if (filters.category) {
      // A category also lists the products of its direct children (parent/child ERP hierarchy).
      where.categories = {
        some: {
          category: {
            OR: [
              { slug: filters.category },
              { parent: { slug: filters.category, isActive: true, deletedAt: null } },
            ],
            isActive: true,
            deletedAt: null,
          },
        },
      };
    }

    if (filters.brand) {
      where.brand = {
        slug: filters.brand,
        isActive: true,
        deletedAt: null,
      };
    }

    const [total, items] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        orderBy: this.buildOrderBy(filters.sort),
        include: productListInclude,
      }),
    ]);

    return { items: items as unknown as ProductWithRelations[], total };
  }

  /**
   * Flash deals, filtered entirely by the database: visible (ACTIVE, not deleted), INBUCO's onSale flag true, a sale price
   * present and strictly below the regular price (column comparison, so a "sale" that is not cheaper never qualifies).
   * Served by idx_products_flash_deals.
   */
  async getFlashDeals(page: number, limit: number): Promise<{ items: ProductWithRelations[]; total: number }> {
    const where: Prisma.ProductWhereInput = {
      ...visibleProductWhere,
      erpOnSale: true,
      salePrice: { not: null, gt: 0, lt: this.prisma.product.fields.regularPrice },
    };
    const [total, items] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        include: productListInclude,
      }),
    ]);
    return { items: items as unknown as ProductWithRelations[], total };
  }

  /**
   * Retrieves an active product by its unique slug.
   */
  async getProductBySlug(slug: string): Promise<ProductDetailWithRelations | null> {
    return this.prisma.product.findFirst({
      where: {
        slug,
        ...visibleProductWhere,
      },
      include: {
        ...productListInclude,
        skinTypes: {
          where: { skinType: { isActive: true } },
          select: { skinType: { select: targetLabelSelect } },
        },
        skinConcerns: {
          where: { skinConcern: { isActive: true } },
          select: { skinConcern: { select: targetLabelSelect } },
        },
        beautyGoals: {
          where: { beautyGoal: { isActive: true } },
          select: { beautyGoal: { select: targetLabelSelect } },
        },
      },
    }) as unknown as Promise<ProductDetailWithRelations | null>;
  }

  /**
   * Retrieves an active product by its ID.
   */
  async getProductById(id: string): Promise<ProductWithRelations | null> {
    return this.prisma.product.findFirst({
      where: {
        id,
        ...visibleProductWhere,
      },
      include: productListInclude,
    }) as unknown as Promise<ProductWithRelations | null>;
  }

  private buildOrderBy(sort?: ProductSortOption): Prisma.ProductOrderByWithRelationInput[] {
    switch (sort) {
      case 'price_asc':
        return [{ regularPrice: 'asc' }, { createdAt: 'desc' }];
      case 'price_desc':
        return [{ regularPrice: 'desc' }, { createdAt: 'desc' }];
      case 'popularity':
        return [
          { purchaseCount: 'desc' },
          { ratingAvg: 'desc' },
          { ratingCount: 'desc' },
        ];
      case 'newest':
      default:
        return [{ createdAt: 'desc' }];
    }
  }
}

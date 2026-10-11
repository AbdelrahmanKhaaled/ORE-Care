import type {
  Brand,
  Category,
  Prisma,
  Product,
  ProductImage,
  ProductVariant,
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

export type ProductWithRelations = Product & {
  brand: Pick<Brand, 'id' | 'name' | 'slug' | 'logoUrl'>;
  categories: Array<{
    category: Pick<Category, 'id' | 'name' | 'slug'>;
  }>;
  images: ProductImage[];
  variants: ProductVariant[];
};

type TargetLabel = { id: string; code: string; name: string };

/** The product page also needs per-variant stock and the skin profile the product targets. */
export type ProductDetailWithRelations = Omit<ProductWithRelations, 'variants'> & {
  variants: Array<
    ProductVariant & { inventory?: { quantityOnHand: number; lowStockThreshold: number } | null }
  >;
  skinTypes?: Array<{ skinType: TargetLabel }>;
  skinConcerns?: Array<{ skinConcern: TargetLabel }>;
  beautyGoals?: Array<{ beautyGoal: TargetLabel }>;
};

const targetLabelSelect = { id: true, code: true, name: true } as const;

export class CatalogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Retrieves all active categories ordered by sortOrder and name.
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
            productCategories: true,
          },
        },
      },
    }) as Promise<CategoryWithRelations[]>;
  }

  /**
   * Retrieves an active category by its slug, including children and parent.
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
            productCategories: true,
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
            products: true,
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
            products: true,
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

    const where: Prisma.ProductWhereInput = {
      status: 'ACTIVE',
      deletedAt: null,
    };

    if (filters.search) {
      const searchTerm = filters.search.trim();
      where.OR = [
        { name: { contains: searchTerm } },
        { shortDescription: { contains: searchTerm } },
        { description: { contains: searchTerm } },
        { keyIngredient: { contains: searchTerm } },
      ];
    }

    if (filters.category) {
      where.categories = {
        some: {
          category: {
            slug: filters.category,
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

    const total = await this.prisma.product.count({ where });

    // Handle price sorting or standard native sorting
    if (filters.sort === 'price_asc' || filters.sort === 'price_desc') {
      const allMatching = await this.prisma.product.findMany({
        where,
        include: {
          brand: {
            select: { id: true, name: true, slug: true, logoUrl: true },
          },
          categories: {
            include: {
              category: {
                select: { id: true, name: true, slug: true },
              },
            },
          },
          images: {
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          },
          variants: {
            where: { isActive: true },
            orderBy: { price: 'asc' },
          },
        },
      }) as ProductWithRelations[];

      allMatching.sort((a, b) => {
        const firstA = a.variants[0];
        const firstB = b.variants[0];
        const minPriceA = firstA ? Number(firstA.price) : Infinity;
        const minPriceB = firstB ? Number(firstB.price) : Infinity;
        return filters.sort === 'price_asc' ? minPriceA - minPriceB : minPriceB - minPriceA;
      });

      const paginatedItems = allMatching.slice(skip, skip + limit);
      return { items: paginatedItems, total };
    }

    const orderBy = this.buildOrderBy(filters.sort);

    const items = await this.prisma.product.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: {
        brand: {
          select: { id: true, name: true, slug: true, logoUrl: true },
        },
        categories: {
          include: {
            category: {
              select: { id: true, name: true, slug: true },
            },
          },
        },
        images: {
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        },
        variants: {
          where: { isActive: true },
          orderBy: { price: 'asc' },
        },
      },
    }) as ProductWithRelations[];

    return { items, total };
  }

  /**
   * Retrieves an active product by its unique slug.
   */
  async getProductBySlug(slug: string): Promise<ProductDetailWithRelations | null> {
    return this.prisma.product.findFirst({
      where: {
        slug,
        status: 'ACTIVE',
        deletedAt: null,
      },
      include: {
        brand: {
          select: { id: true, name: true, slug: true, logoUrl: true },
        },
        categories: {
          include: {
            category: {
              select: { id: true, name: true, slug: true },
            },
          },
        },
        images: {
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        },
        variants: {
          where: { isActive: true },
          orderBy: { price: 'asc' },
          include: {
            inventory: { select: { quantityOnHand: true, lowStockThreshold: true } },
          },
        },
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
    }) as Promise<ProductDetailWithRelations | null>;
  }

  /**
   * Retrieves an active product by its ID.
   */
  async getProductById(id: string): Promise<ProductWithRelations | null> {
    return this.prisma.product.findFirst({
      where: {
        id,
        status: 'ACTIVE',
        deletedAt: null,
      },
      include: {
        brand: {
          select: { id: true, name: true, slug: true, logoUrl: true },
        },
        categories: {
          include: {
            category: {
              select: { id: true, name: true, slug: true },
            },
          },
        },
        images: {
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
        },
        variants: {
          where: { isActive: true },
          orderBy: { price: 'asc' },
        },
      },
    }) as Promise<ProductWithRelations | null>;
  }

  private buildOrderBy(sort?: ProductSortOption): Prisma.ProductOrderByWithRelationInput[] {
    switch (sort) {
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

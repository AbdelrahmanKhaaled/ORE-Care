import { AppError } from '../../common/errors/AppError.js';
import { resolveVariantPricing } from '../../common/utils/variant-pricing.js';
import type {
  BrandDetail,
  BrandSummary,
  CategoryDetail,
  CategorySummary,
  PaginatedResult,
  ProductDetail,
  ProductListFilters,
  ProductListItem,
  VariantStockStatus,
} from './catalog.types.js';
import { MAX_CART_ITEM_QUANTITY } from '../cart/cart.validation.js';
import type {
  BrandWithRelations,
  CatalogRepository,
  CategoryWithRelations,
  ProductDetailWithRelations,
  ProductWithRelations,
} from './catalog.repository.js';

export class CatalogService {
  constructor(private readonly catalogRepository: CatalogRepository) {}

  /**
   * Retrieves all active categories.
   */
  async listCategories(): Promise<CategorySummary[]> {
    const categories = await this.catalogRepository.getCategories();
    return categories.map((cat) => this.toCategorySummary(cat));
  }

  /**
   * Retrieves an active category by its slug.
   */
  async getCategoryBySlug(slug: string): Promise<CategoryDetail> {
    const category = await this.catalogRepository.getCategoryBySlug(slug);

    if (!category) {
      throw AppError.notFound(`Category with slug '${slug}' not found`);
    }

    return this.toCategoryDetail(category);
  }

  /**
   * Retrieves all active brands.
   */
  async listBrands(): Promise<BrandSummary[]> {
    const brands = await this.catalogRepository.getBrands();
    return brands.map((b) => this.toBrandSummary(b));
  }

  /**
   * Retrieves an active brand by its slug.
   */
  async getBrandBySlug(slug: string): Promise<BrandDetail> {
    const brand = await this.catalogRepository.getBrandBySlug(slug);

    if (!brand) {
      throw AppError.notFound(`Brand with slug '${slug}' not found`);
    }

    return this.toBrandDetail(brand);
  }

  /**
   * Retrieves paginated active products with filtering and sorting.
   */
  async listProducts(filters: ProductListFilters): Promise<PaginatedResult<ProductListItem>> {
    const page = filters.page && filters.page > 0 ? filters.page : 1;
    const limit = filters.limit && filters.limit > 0 ? filters.limit : 20;

    const { items, total } = await this.catalogRepository.getProducts({
      ...filters,
      page,
      limit,
    });

    const mappedItems = items.map((product) => this.toProductListItem(product));
    const totalPages = total > 0 ? Math.ceil(total / limit) : 0;

    return {
      items: mappedItems,
      pagination: {
        page,
        limit,
        total,
        totalPages,
      },
    };
  }

  /**
   * Retrieves an active product by its unique slug including brand, categories, images, and variants.
   */
  async getProductBySlug(slug: string): Promise<ProductDetail> {
    const product = await this.catalogRepository.getProductBySlug(slug);

    if (!product) {
      throw AppError.notFound(`Product with slug '${slug}' not found`);
    }

    return this.toProductDetail(product);
  }

  /**
   * Formats a Category entity into a summary response.
   */
  private toCategorySummary(cat: CategoryWithRelations): CategorySummary {
    return {
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      imageUrl: cat.imageUrl,
      productCount: cat._count?.productCategories ?? 0,
    };
  }

  /**
   * Formats a Category entity into a detailed response with hierarchy.
   */
  private toCategoryDetail(cat: CategoryWithRelations): CategoryDetail {
    return {
      id: cat.id,
      parentId: cat.parentId,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      imageUrl: cat.imageUrl,
      sortOrder: cat.sortOrder,
      isActive: cat.isActive,
      productCount: cat._count?.productCategories ?? 0,
      parent: cat.parent
        ? {
            id: cat.parent.id,
            name: cat.parent.name,
            slug: cat.parent.slug,
            description: cat.parent.description,
            imageUrl: cat.parent.imageUrl,
          }
        : null,
      children: cat.children
        ? cat.children.map((child) => ({
            id: child.id,
            name: child.name,
            slug: child.slug,
            description: child.description,
            imageUrl: child.imageUrl,
          }))
        : [],
    };
  }

  /**
   * Formats a Brand entity into a summary response.
   */
  private toBrandSummary(b: BrandWithRelations): BrandSummary {
    return {
      id: b.id,
      name: b.name,
      slug: b.slug,
      logoUrl: b.logoUrl,
      bannerUrl: b.bannerUrl,
      tagline: b.tagline,
      description: b.description,
      productCount: b._count?.products ?? 0,
    };
  }

  /**
   * Formats a Brand entity into a detailed response.
   */
  private toBrandDetail(b: BrandWithRelations): BrandDetail {
    return {
      id: b.id,
      name: b.name,
      slug: b.slug,
      logoUrl: b.logoUrl,
      bannerUrl: b.bannerUrl,
      tagline: b.tagline,
      description: b.description,
      sortOrder: b.sortOrder,
      isActive: b.isActive,
      productCount: b._count?.products ?? 0,
    };
  }

  /**
   * Formats a Product entity into a catalog list item.
   */
  private toProductListItem(product: ProductWithRelations): ProductListItem {
    const activeVariants = product.variants.filter((v) => v.isActive);
    let minPrice = 0;
    let compareAtPrice: number | null = null;

    if (activeVariants.length > 0) {
      const withPricing = activeVariants.map((v) => ({
        variant: v,
        pricing: resolveVariantPricing(v),
      }));
      withPricing.sort((a, b) => a.pricing.price - b.pricing.price);
      const first = withPricing[0];
      if (first) {
        minPrice = first.pricing.price;
        compareAtPrice = first.pricing.compareAtPrice;
      }
    }

    const primaryImage =
      product.images.find((img) => img.isPrimary)?.url ??
      product.images[0]?.url ??
      null;

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      price: minPrice,
      compareAtPrice,
      ratingAvg: Number(product.ratingAvg),
      ratingCount: product.ratingCount,
      isFeatured: product.isFeatured,
      brand: {
        id: product.brand.id,
        name: product.brand.name,
        slug: product.brand.slug,
      },
      categories: product.categories.map((pc) => ({
        id: pc.category.id,
        name: pc.category.name,
        slug: pc.category.slug,
      })),
      primaryImage,
      hasMultipleVariants: activeVariants.length > 1,
    };
  }

  /**
   * Formats a Product entity into a comprehensive product detail response.
   */
  private toProductDetail(product: ProductDetailWithRelations): ProductDetail {
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      description: product.description,
      howToUse: product.howToUse,
      ingredients: product.ingredients,
      keyIngredient: product.keyIngredient,
      status: product.status,
      isFeatured: product.isFeatured,
      ratingAvg: Number(product.ratingAvg),
      ratingCount: product.ratingCount,
      purchaseCount: product.purchaseCount,
      brand: {
        id: product.brand.id,
        name: product.brand.name,
        slug: product.brand.slug,
        logoUrl: product.brand.logoUrl,
      },
      categories: product.categories.map((pc) => ({
        id: pc.category.id,
        name: pc.category.name,
        slug: pc.category.slug,
      })),
      images: product.images.map((img) => ({
        id: img.id,
        url: img.url,
        altText: img.altText,
        isPrimary: img.isPrimary,
        sortOrder: img.sortOrder,
      })),
      variants: product.variants.map((v) => {
        const onHand = Math.max(0, v.inventory?.quantityOnHand ?? 0);
        const lowStockThreshold = v.inventory?.lowStockThreshold ?? 0;
        const pricing = resolveVariantPricing(v);
        return {
          id: v.id,
          sku: v.sku,
          sizeValue: v.sizeValue !== null ? Number(v.sizeValue) : null,
          sizeUnit: v.sizeUnit,
          price: pricing.price,
          compareAtPrice: pricing.compareAtPrice,
          isActive: v.isActive,
          stockStatus: toStockStatus(onHand, lowStockThreshold),
          availableQuantity: Math.min(onHand, MAX_CART_ITEM_QUANTITY),
        };
      }),
      skinTypes: (product.skinTypes ?? []).map((entry) => entry.skinType),
      skinConcerns: (product.skinConcerns ?? []).map((entry) => entry.skinConcern),
      beautyGoals: (product.beautyGoals ?? []).map((entry) => entry.beautyGoal),
      createdAt: product.createdAt,
    };
  }
}

function toStockStatus(onHand: number, lowStockThreshold: number): VariantStockStatus {
  if (onHand <= 0) return 'OUT_OF_STOCK';
  return onHand <= lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK';
}

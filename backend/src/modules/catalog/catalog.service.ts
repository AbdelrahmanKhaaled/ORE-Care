import { AppError } from '../../common/errors/AppError.js';
import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type {
  BrandDetail,
  BrandSummary,
  CategoryDetail,
  CategorySummary,
  CategoryTreeNode,
  PaginatedResult,
  ProductCategoryRef,
  ProductDetail,
  ProductListFilters,
  ProductListItem,
  StockStatus,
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
   * Retrieves the active ERP category hierarchy as a tree of root categories.
   */
  async listCategories(): Promise<CategoryTreeNode[]> {
    const categories = await this.catalogRepository.getCategories();
    const nodes = new Map<string, CategoryTreeNode>();
    for (const cat of categories) {
      nodes.set(cat.id, {
        ...this.toCategorySummary(cat),
        parentId: cat.parentId,
        sortOrder: cat.sortOrder,
        children: [],
      });
    }

    const roots: CategoryTreeNode[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      // A category whose parent is inactive or missing is promoted to a root so it stays reachable.
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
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

  /** Best sellers by real sold quantity (see CatalogRepository.getBestSellers), same item shape as the catalog list. */
  async listBestSellers(page: number, limit: number): Promise<PaginatedResult<ProductListItem>> {
    const { items, total } = await this.catalogRepository.getBestSellers(page, limit);
    return {
      items: items.map((product) => this.toProductListItem(product)),
      pagination: { page, limit, total, totalPages: total > 0 ? Math.ceil(total / limit) : 0 },
    };
  }

  /** These products in the shape of the catalogue list; ones that are not on sale are left out. */
  async getProductsByIds(ids: string[]): Promise<ProductListItem[]> {
    return (await this.catalogRepository.getProductsByIds(ids)).map((product) => this.toProductListItem(product));
  }

  /** Active on-sale products (same item shape as the catalog list), paginated. */
  async listFlashDeals(page: number, limit: number): Promise<PaginatedResult<ProductListItem>> {
    const { items, total } = await this.catalogRepository.getFlashDeals(page, limit);
    return {
      items: items.map((product) => this.toProductListItem(product)),
      pagination: { page, limit, total, totalPages: total > 0 ? Math.ceil(total / limit) : 0 },
    };
  }

  /**
   * Retrieves an active product by its unique slug including brand, categories, images, price and stock.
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
      nameAr: cat.nameAr,
      nameEn: cat.nameEn,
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
      ...this.toCategorySummary(cat),
      parentId: cat.parentId,
      sortOrder: cat.sortOrder,
      isActive: cat.isActive,
      parent: cat.parent ? this.toCategorySummary(cat.parent) : null,
      children: cat.children
        ? cat.children.map((child) => {
            const { productCount: _ignored, ...summary } = this.toCategorySummary(child);
            return summary;
          })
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
      ...this.toBrandSummary(b),
      sortOrder: b.sortOrder,
      isActive: b.isActive,
    };
  }

  private toCategoryRefs(product: ProductWithRelations): ProductCategoryRef[] {
    return product.categories.map((pc) => ({
      id: pc.category.id,
      name: pc.category.name,
      nameAr: pc.category.nameAr,
      nameEn: pc.category.nameEn,
      slug: pc.category.slug,
    }));
  }

  /**
   * Formats a Product entity into a catalog list item.
   */
  private toProductListItem(product: ProductWithRelations): ProductListItem {
    const pricing = resolveProductPricing(product);
    const sellable = sellableQuantity(product.inventory);

    const primaryImage =
      product.images.find((img) => img.isPrimary)?.url ??
      product.images[0]?.url ??
      null;

    return {
      id: product.id,
      name: product.name,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      slug: product.slug,
      sku: product.sku,
      barcode: product.barcode,
      shortDescription: product.shortDescription,
      price: pricing.price,
      regularPrice: pricing.regularPrice,
      salePrice: pricing.salePrice,
      compareAtPrice: pricing.compareAtPrice,
      onSale: pricing.onSale,
      currency: product.currency,
      sizeValue: product.sizeValue !== null ? Number(product.sizeValue) : null,
      sizeUnit: product.sizeUnit,
      inStock: sellable > 0,
      availableQuantity: Math.min(sellable, MAX_CART_ITEM_QUANTITY),
      ratingAvg: Number(product.ratingAvg),
      ratingCount: product.ratingCount,
      isFeatured: product.isFeatured,
      brand: product.brand
        ? { id: product.brand.id, name: product.brand.name, slug: product.brand.slug }
        : null,
      categories: this.toCategoryRefs(product),
      primaryImage,
    };
  }

  /**
   * Formats a Product entity into a comprehensive product detail response.
   */
  private toProductDetail(product: ProductDetailWithRelations): ProductDetail {
    const pricing = resolveProductPricing(product);
    const sellable = sellableQuantity(product.inventory);
    return {
      id: product.id,
      name: product.name,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      slug: product.slug,
      sku: product.sku,
      barcode: product.barcode,
      shortDescription: product.shortDescription,
      description: product.description,
      descriptionAr: product.descriptionAr,
      descriptionEn: product.descriptionEn,
      howToUse: product.howToUse,
      ingredients: product.ingredients,
      keyIngredient: product.keyIngredient,
      status: product.status,
      isFeatured: product.isFeatured,
      ratingAvg: Number(product.ratingAvg),
      ratingCount: product.ratingCount,
      purchaseCount: product.purchaseCount,
      price: pricing.price,
      regularPrice: pricing.regularPrice,
      salePrice: pricing.salePrice,
      compareAtPrice: pricing.compareAtPrice,
      onSale: pricing.onSale,
      currency: product.currency,
      sizeValue: product.sizeValue !== null ? Number(product.sizeValue) : null,
      sizeUnit: product.sizeUnit,
      inStock: sellable > 0,
      stockStatus: toStockStatus(sellable, product.inventory?.lowStockThreshold ?? 0),
      availableQuantity: Math.min(sellable, MAX_CART_ITEM_QUANTITY),
      brand: product.brand
        ? {
            id: product.brand.id,
            name: product.brand.name,
            slug: product.brand.slug,
            logoUrl: product.brand.logoUrl,
          }
        : null,
      categories: this.toCategoryRefs(product),
      images: product.images.map((img) => ({
        id: img.id,
        url: img.url,
        altText: img.altText,
        isPrimary: img.isPrimary,
        sortOrder: img.sortOrder,
      })),
      skinTypes: (product.skinTypes ?? []).map((entry) => entry.skinType),
      skinConcerns: (product.skinConcerns ?? []).map((entry) => entry.skinConcern),
      beautyGoals: (product.beautyGoals ?? []).map((entry) => entry.beautyGoal),
      createdAt: product.createdAt,
    };
  }
}

/** Sellable stock = ERP availability minus local reservations, never negative. */
function sellableQuantity(
  inventory: { erpAvailable: number; reservedQuantity: number } | null | undefined,
): number {
  if (!inventory) return 0;
  return Math.max(0, inventory.erpAvailable - inventory.reservedQuantity);
}

function toStockStatus(sellable: number, lowStockThreshold: number): StockStatus {
  if (sellable <= 0) return 'OUT_OF_STOCK';
  return sellable <= lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK';
}

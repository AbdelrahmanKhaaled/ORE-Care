import { AppError } from '../../../common/errors/AppError.js';
import { resolveProductPricing } from '../../../common/utils/product-pricing.js';
import { generateUuidV7 } from '../../../common/utils/uuid.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type {
  AdminProductAvailability,
  AdminProductDetail,
  AdminProductSummary,
  AdminStockStatus,
  Paginated,
} from '../admin.types.js';
import { slugify, toNullableNumber, toNumber, toPagination, toSkipTake } from '../admin.utils.js';
import type { ProductListQueryInput, UpdateProductBodyInput } from '../admin.validation.js';
import type {
  AdminProductDetailRecord,
  AdminProductsRepository,
  AdminProductSummaryRecord,
  ProductEnrichmentData,
} from './products.repository.js';

const TAG_SLUG_MAX = 80;
/** Mirrors the `@default(5)` of `Inventory.lowStockThreshold` for products without a record yet. */
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export class AdminProductsService {
  constructor(
    private readonly productsRepository: AdminProductsRepository,
    private readonly auditService: AuditService,
  ) {}

  async listProducts(query: ProductListQueryInput): Promise<Paginated<AdminProductSummary>> {
    const { items, total } = await this.productsRepository.listProducts({
      ...toSkipTake(query),
      search: query.search,
      status: query.status,
      brandId: query.brandId,
      categoryId: query.categoryId,
      includeDeleted: query.includeDeleted,
    });

    return { items: items.map((p) => this.toSummary(p)), pagination: toPagination(query, total) };
  }

  async getProduct(id: string): Promise<AdminProductDetail> {
    const product = await this.productsRepository.getProductById(id);
    if (!product) {
      throw AppError.notFound('Product not found');
    }
    return this.toDetail(product);
  }

  /** Updates only the local enrichment of a product; ERP-owned fields are never written here. */
  async updateEnrichment(
    id: string,
    input: UpdateProductBodyInput,
    audit: AuditActorContext,
  ): Promise<AdminProductDetail> {
    const existing = await this.productsRepository.getProductById(id);
    if (!existing || existing.deletedAt) {
      throw AppError.notFound('Product not found');
    }
    await this.assertReferences(input);

    const scalars: ProductEnrichmentData = {
      howToUse: input.howToUse,
      ingredients: input.ingredients,
      keyIngredient: input.keyIngredient,
      isFeatured: input.isFeatured,
    };

    await this.productsRepository.runInTransaction(async (tx) => {
      if (Object.values(scalars).some((value) => value !== undefined)) {
        await this.productsRepository.updateEnrichment(id, scalars, tx);
      }
      if (input.skinTypeIds) await this.productsRepository.replaceSkinTypes(id, input.skinTypeIds, tx);
      if (input.skinConcernIds) await this.productsRepository.replaceSkinConcerns(id, input.skinConcernIds, tx);
      if (input.beautyGoalIds) await this.productsRepository.replaceBeautyGoals(id, input.beautyGoalIds, tx);
      if (input.tags) {
        await this.productsRepository.replaceTags(
          id,
          input.tags.map((name) => ({ id: generateUuidV7(), name, slug: toTagSlug(name) })),
          tx,
        );
      }
    });

    const updated = await this.getProduct(id);
    await this.auditService.log({
      ...audit,
      action: 'PRODUCT_UPDATED',
      module: 'PRODUCTS',
      entityType: 'Product',
      entityId: updated.id,
      oldValue: { isFeatured: existing.isFeatured, keyIngredient: existing.keyIngredient },
      newValue: { isFeatured: updated.isFeatured, keyIngredient: updated.keyIngredient, fields: Object.keys(input) },
    });
    return updated;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async assertReferences(
    input: Pick<UpdateProductBodyInput, 'skinTypeIds' | 'skinConcernIds' | 'beautyGoalIds'>,
  ): Promise<void> {
    const checks: Array<[string, string[] | undefined, (ids: string[]) => Promise<string[]>]> = [
      ['skin types', input.skinTypeIds, (ids) => this.productsRepository.findExistingSkinTypeIds(ids)],
      ['skin concerns', input.skinConcernIds, (ids) => this.productsRepository.findExistingSkinConcernIds(ids)],
      ['beauty goals', input.beautyGoalIds, (ids) => this.productsRepository.findExistingBeautyGoalIds(ids)],
    ];

    for (const [label, ids, find] of checks) {
      if (!ids || ids.length === 0) continue;
      const found = new Set(await find(ids));
      const missing = ids.filter((id) => !found.has(id));
      if (missing.length > 0) {
        throw AppError.badRequest(`Some ${label} were not found`, { missing });
      }
    }
  }

  private toSummary(product: AdminProductSummaryRecord | AdminProductDetailRecord): AdminProductSummary {
    const pricing = resolveProductPricing(product);
    const primaryImage = product.images.find((image) => 'isPrimary' in image && image.isPrimary) ?? product.images[0];

    return {
      id: product.id,
      erpExternalId: product.erpExternalId,
      name: product.name,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      slug: product.slug,
      sku: product.sku,
      barcode: product.barcode,
      status: product.status,
      isFeatured: product.isFeatured,
      brand: product.brand ? { id: product.brand.id, name: product.brand.name } : null,
      primaryImage: primaryImage?.url ?? null,
      categories: product.categories.map((c) => ({ id: c.category.id, name: c.category.name })),
      price: pricing.price,
      regularPrice: pricing.regularPrice,
      salePrice: pricing.salePrice,
      compareAtPrice: pricing.compareAtPrice,
      onSale: pricing.onSale,
      currency: product.currency,
      availability: toAvailability(product.inventory),
      erpUpdatedAt: product.erpUpdatedAt,
      erpSyncedAt: product.erpSyncedAt,
      ratingAvg: toNumber(product.ratingAvg),
      ratingCount: product.ratingCount,
      publishedAt: product.publishedAt,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      deletedAt: product.deletedAt,
    };
  }

  private toDetail(product: AdminProductDetailRecord): AdminProductDetail {
    return {
      ...this.toSummary(product),
      shortDescription: product.shortDescription,
      description: product.description,
      descriptionAr: product.descriptionAr,
      descriptionEn: product.descriptionEn,
      erpPrice: toNullableNumber(product.erpPrice),
      pricesIncludeVat: product.pricesIncludeVat,
      vatRate: toNullableNumber(product.vatRate),
      sizeValue: toNullableNumber(product.sizeValue),
      sizeUnit: product.sizeUnit,
      howToUse: product.howToUse,
      ingredients: product.ingredients,
      keyIngredient: product.keyIngredient,
      tags: product.tags.map((t) => t.tag),
      categories: product.categories.map((c) => c.category),
      skinTypes: product.skinTypes.map((s) => s.skinType),
      skinConcerns: product.skinConcerns.map((s) => s.skinConcern),
      beautyGoals: product.beautyGoals.map((g) => g.beautyGoal),
      images: product.images,
      branches: product.branchStock.map((row) => ({
        branchId: row.branchId,
        name: row.branch.name,
        erpAvailable: row.erpAvailable,
      })),
    };
  }
}

function toTagSlug(name: string): string {
  return slugify(name, TAG_SLUG_MAX) || name.toLowerCase().replace(/\s+/g, '-').slice(0, TAG_SLUG_MAX);
}

function toAvailability(
  inventory: { erpAvailable: number; reservedQuantity: number; lowStockThreshold: number } | null,
): AdminProductAvailability {
  const erpAvailable = inventory?.erpAvailable ?? 0;
  const reservedQuantity = inventory?.reservedQuantity ?? 0;
  const lowStockThreshold = inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD;
  const sellable = Math.max(0, erpAvailable - reservedQuantity);
  const stockStatus: AdminStockStatus =
    sellable <= 0 ? 'OUT_OF_STOCK' : sellable <= lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK';
  return { erpAvailable, reservedQuantity, sellable, lowStockThreshold, stockStatus };
}

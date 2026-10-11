import { AppError } from '../../../common/errors/AppError.js';
import { generateUuidV7 } from '../../../common/utils/uuid.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { ProductStatus } from '../../../generated/prisma/enums.js';
import type { AdminProductDetail, AdminProductSummary, Paginated } from '../admin.types.js';
import {
  isUniqueConstraintError,
  resolveSlug,
  toNullableNumber,
  toNumber,
  toPagination,
  toSkipTake,
} from '../admin.utils.js';
import type {
  CreateProductBodyInput,
  ProductListQueryInput,
  UpdateProductBodyInput,
} from '../admin.validation.js';
import type {
  AdminProductDetailRecord,
  AdminProductsRepository,
  AdminProductSummaryRecord,
  ImageData,
  ProductScalarData,
} from './products.repository.js';

const PRODUCT_SLUG_MAX = 220;

type ImageInput = NonNullable<CreateProductBodyInput['images']>[number];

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

  async createProduct(input: CreateProductBodyInput, audit: AuditActorContext): Promise<AdminProductDetail> {
    const slug = resolveSlug(input.slug, input.name, PRODUCT_SLUG_MAX);

    await this.assertBrand(input.brandId);
    await this.assertReferences(input);
    await this.assertSlugAvailable(slug);
    await this.assertSkusAvailable(input.variants.map((v) => v.sku));

    const productId = generateUuidV7();
    const status = input.status ?? ProductStatus.DRAFT;

    try {
      await this.productsRepository.runInTransaction(async (tx) => {
        await this.productsRepository.createProduct(
          {
            id: productId,
            brandId: input.brandId,
            name: input.name,
            slug,
            shortDescription: input.shortDescription ?? null,
            description: input.description ?? null,
            howToUse: input.howToUse ?? null,
            ingredients: input.ingredients ?? null,
            keyIngredient: input.keyIngredient ?? null,
            status,
            isFeatured: input.isFeatured ?? false,
            publishedAt: status === ProductStatus.ACTIVE ? new Date() : null,
          },
          tx,
        );
        await this.writeRelations(productId, input, tx);
        await this.productsRepository.createVariants(
          productId,
          input.variants.map((v) => ({ ...v, id: generateUuidV7() })),
          tx,
        );
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('A product with the same slug or variant SKU already exists');
      }
      throw error;
    }

    const created = await this.getProduct(productId);
    await this.auditService.log({
      ...audit,
      action: 'PRODUCT_CREATED',
      module: 'PRODUCTS',
      entityType: 'Product',
      entityId: created.id,
      newValue: { name: created.name, slug: created.slug, status: created.status },
    });
    return created;
  }

  async updateProduct(id: string, input: UpdateProductBodyInput, audit: AuditActorContext): Promise<AdminProductDetail> {
    const existing = await this.productsRepository.getProductById(id);
    if (!existing || existing.deletedAt) {
      throw AppError.notFound('Product not found');
    }
    const previous = { name: existing.name, slug: existing.slug, status: existing.status };

    if (input.brandId !== undefined && input.brandId !== existing.brand.id) {
      await this.assertBrand(input.brandId);
    }
    await this.assertReferences(input);

    const nextSlug = input.slug ?? existing.slug;
    if (nextSlug !== existing.slug) {
      await this.assertSlugAvailable(nextSlug, id);
    }

    if (input.variants) {
      this.assertVariantIdsBelong(existing, input.variants);
      await this.assertSkusAvailable(
        input.variants.map((v) => v.sku),
        id,
      );
    }

    const scalars: ProductScalarData = {
      brandId: input.brandId,
      name: input.name,
      slug: nextSlug !== existing.slug ? nextSlug : undefined,
      shortDescription: input.shortDescription,
      description: input.description,
      howToUse: input.howToUse,
      ingredients: input.ingredients,
      keyIngredient: input.keyIngredient,
      status: input.status,
      isFeatured: input.isFeatured,
      ...(input.status === ProductStatus.ACTIVE && existing.publishedAt === null && { publishedAt: new Date() }),
    };

    try {
      await this.productsRepository.runInTransaction(async (tx) => {
        if (Object.values(scalars).some((value) => value !== undefined)) {
          await this.productsRepository.updateProduct(id, scalars, tx);
        }
        await this.writeRelations(id, input, tx);

        if (input.variants) {
          const keepIds: string[] = [];
          const created: Array<(typeof input.variants)[number] & { id: string }> = [];

          for (const { id: variantId, ...variant } of input.variants) {
            if (variantId) {
              keepIds.push(variantId);
              await this.productsRepository.updateVariant(variantId, variant, tx);
            } else {
              const newId = generateUuidV7();
              keepIds.push(newId);
              created.push({ ...variant, id: newId });
            }
          }

          await this.productsRepository.deactivateVariantsExcept(id, keepIds, tx);
          await this.productsRepository.createVariants(id, created, tx);
        }
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('A product with the same slug or variant SKU already exists');
      }
      throw error;
    }

    const updated = await this.getProduct(id);
    await this.auditService.log({
      ...audit,
      action: 'PRODUCT_UPDATED',
      module: 'PRODUCTS',
      entityType: 'Product',
      entityId: updated.id,
      oldValue: previous,
      newValue: { name: updated.name, slug: updated.slug, status: updated.status },
    });
    return updated;
  }

  /** Soft delete: hides the product everywhere while keeping order history intact. */
  async deleteProduct(id: string, audit: AuditActorContext): Promise<void> {
    const existing = await this.productsRepository.getProductById(id);
    if (!existing || existing.deletedAt) {
      throw AppError.notFound('Product not found');
    }

    await this.productsRepository.updateProduct(id, {
      deletedAt: new Date(),
      status: ProductStatus.ARCHIVED,
      isFeatured: false,
    });
    await this.auditService.log({
      ...audit,
      action: 'PRODUCT_DELETED',
      module: 'PRODUCTS',
      entityType: 'Product',
      entityId: id,
      oldValue: { name: existing.name, status: existing.status },
      newValue: { status: ProductStatus.ARCHIVED },
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async writeRelations(
    productId: string,
    input: Pick<
      UpdateProductBodyInput,
      'categoryIds' | 'skinTypeIds' | 'skinConcernIds' | 'beautyGoalIds' | 'images'
    >,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (input.categoryIds) await this.productsRepository.replaceCategories(productId, input.categoryIds, tx);
    if (input.skinTypeIds) await this.productsRepository.replaceSkinTypes(productId, input.skinTypeIds, tx);
    if (input.skinConcernIds) {
      await this.productsRepository.replaceSkinConcerns(productId, input.skinConcernIds, tx);
    }
    if (input.beautyGoalIds) await this.productsRepository.replaceBeautyGoals(productId, input.beautyGoalIds, tx);
    if (input.images) {
      await this.productsRepository.replaceImages(productId, this.normalizeImages(input.images), tx);
    }
  }

  /** Orders images by position and guarantees exactly one primary image when any exist. */
  private normalizeImages(images: ImageInput[]): Array<ImageData & { id: string }> {
    const primaryIndex = Math.max(
      images.findIndex((image) => image.isPrimary),
      0,
    );
    return images.map((image, index) => ({
      id: generateUuidV7(),
      url: image.url,
      altText: image.altText ?? null,
      isPrimary: index === primaryIndex,
      sortOrder: index,
    }));
  }

  private async assertBrand(brandId: string): Promise<void> {
    const brand = await this.productsRepository.findBrand(brandId);
    if (!brand || brand.deletedAt) {
      throw AppError.badRequest('Brand not found');
    }
  }

  private async assertReferences(
    input: Pick<UpdateProductBodyInput, 'categoryIds' | 'skinTypeIds' | 'skinConcernIds' | 'beautyGoalIds'>,
  ): Promise<void> {
    const checks: Array<[string, string[] | undefined, (ids: string[]) => Promise<string[]>]> = [
      ['categories', input.categoryIds, (ids) => this.productsRepository.findExistingCategoryIds(ids)],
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

  private async assertSlugAvailable(slug: string, productId?: string): Promise<void> {
    const owner = await this.productsRepository.findProductBySlug(slug);
    if (owner && owner.id !== productId) {
      throw AppError.conflict('A product with this slug already exists');
    }
  }

  private async assertSkusAvailable(skus: string[], productId?: string): Promise<void> {
    const taken = (await this.productsRepository.findVariantsBySkus(skus)).filter(
      (variant) => variant.productId !== productId,
    );
    if (taken.length > 0) {
      throw AppError.conflict('Some variant SKUs are already in use', { skus: taken.map((v) => v.sku) });
    }
  }

  private assertVariantIdsBelong(
    product: AdminProductDetailRecord,
    variants: NonNullable<UpdateProductBodyInput['variants']>,
  ): void {
    const ownIds = new Set(product.variants.map((v) => v.id));
    const foreign = variants.flatMap((v) => (v.id && !ownIds.has(v.id) ? [v.id] : []));
    if (foreign.length > 0) {
      throw AppError.badRequest('Some variants do not belong to this product', { variantIds: foreign });
    }
  }

  private toSummary(product: AdminProductSummaryRecord | AdminProductDetailRecord): AdminProductSummary {
    const activeVariants = product.variants.filter((v) => v.isActive);
    const prices = activeVariants.map((v) => toNumber(v.price));
    const primaryImage = product.images.find((image) => 'isPrimary' in image && image.isPrimary) ?? product.images[0];

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      status: product.status,
      isFeatured: product.isFeatured,
      brand: { id: product.brand.id, name: product.brand.name },
      primaryImage: primaryImage?.url ?? null,
      variantCount: product.variants.length,
      skus: product.variants.map((v) => v.sku),
      categories: product.categories.map((c) => ({ id: c.category.id, name: c.category.name })),
      minPrice: prices.length > 0 ? Math.min(...prices) : null,
      maxPrice: prices.length > 0 ? Math.max(...prices) : null,
      totalStock: activeVariants.reduce((sum, v) => sum + (v.inventory?.quantityOnHand ?? 0), 0),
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
      howToUse: product.howToUse,
      ingredients: product.ingredients,
      keyIngredient: product.keyIngredient,
      categories: product.categories.map((c) => c.category),
      skinTypes: product.skinTypes.map((s) => s.skinType),
      skinConcerns: product.skinConcerns.map((s) => s.skinConcern),
      beautyGoals: product.beautyGoals.map((g) => g.beautyGoal),
      variants: product.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        sizeValue: toNullableNumber(v.sizeValue),
        sizeUnit: v.sizeUnit,
        price: toNumber(v.price),
        compareAtPrice: toNullableNumber(v.compareAtPrice),
        discountType: v.discountType ?? null,
        discountValue: toNullableNumber(v.discountValue),
        discountStartDate: v.discountStartDate ? v.discountStartDate.toISOString() : null,
        discountEndDate: v.discountEndDate ? v.discountEndDate.toISOString() : null,
        isActive: v.isActive,
        quantityOnHand: v.inventory?.quantityOnHand ?? 0,
      })),
      images: product.images,
    };
  }
}

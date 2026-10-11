import { AppError } from '../../../common/errors/AppError.js';
import { generateUuidV7 } from '../../../common/utils/uuid.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type { AdminBrandResponse, Paginated } from '../admin.types.js';
import { isUniqueConstraintError, resolveSlug, toPagination, toSkipTake } from '../admin.utils.js';
import type { BrandListQueryInput, CreateBrandBodyInput, UpdateBrandBodyInput } from '../admin.validation.js';
import type { AdminBrandRecord, AdminBrandsRepository } from './brands.repository.js';

const BRAND_SLUG_MAX = 120;

export class AdminBrandsService {
  constructor(
    private readonly brandsRepository: AdminBrandsRepository,
    private readonly auditService: AuditService,
  ) {}

  async listBrands(query: BrandListQueryInput): Promise<Paginated<AdminBrandResponse>> {
    const { items, total } = await this.brandsRepository.listBrands({
      ...toSkipTake(query),
      search: query.search,
      isActive: query.isActive,
    });
    return { items: items.map(toBrandResponse), pagination: toPagination(query, total) };
  }

  async getBrand(id: string): Promise<AdminBrandResponse> {
    return toBrandResponse(await this.findActiveOrThrow(id));
  }

  async createBrand(input: CreateBrandBodyInput, audit: AuditActorContext): Promise<AdminBrandResponse> {
    const slug = resolveSlug(input.slug, input.name, BRAND_SLUG_MAX);
    await this.assertNameAvailable(input.name);
    await this.assertSlugAvailable(slug);

    let created: AdminBrandRecord;
    try {
      created = await this.brandsRepository.create(generateUuidV7(), {
        name: input.name,
        slug,
        logoUrl: input.logoUrl ?? null,
        bannerUrl: input.bannerUrl ?? null,
        tagline: input.tagline ?? null,
        description: input.description ?? null,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      });
    } catch (error) {
      throw mapConflict(error);
    }

    await this.auditService.log({
      ...audit,
      action: 'BRAND_CREATED',
      module: 'BRANDS',
      entityType: 'Brand',
      entityId: created.id,
      newValue: brandSnapshot(created),
    });
    return toBrandResponse(created);
  }

  async updateBrand(id: string, input: UpdateBrandBodyInput, audit: AuditActorContext): Promise<AdminBrandResponse> {
    const existing = await this.findActiveOrThrow(id);

    if (input.name !== undefined && input.name !== existing.name) {
      await this.assertNameAvailable(input.name);
    }
    if (input.slug !== undefined && input.slug !== existing.slug) {
      await this.assertSlugAvailable(input.slug);
    }

    let updated: AdminBrandRecord;
    try {
      updated = await this.brandsRepository.update(id, input);
    } catch (error) {
      throw mapConflict(error);
    }

    await this.auditService.log({
      ...audit,
      action: 'BRAND_UPDATED',
      module: 'BRANDS',
      entityType: 'Brand',
      entityId: id,
      oldValue: brandSnapshot(existing),
      newValue: brandSnapshot(updated),
    });
    return toBrandResponse(updated);
  }

  async deleteBrand(id: string, audit: AuditActorContext): Promise<void> {
    const existing = await this.findActiveOrThrow(id);
    if (existing._count.products > 0) {
      throw AppError.conflict('Brand still has products; move or delete them first');
    }
    await this.brandsRepository.softDelete(id);

    await this.auditService.log({
      ...audit,
      action: 'BRAND_DELETED',
      module: 'BRANDS',
      entityType: 'Brand',
      entityId: id,
      oldValue: { name: existing.name, slug: existing.slug },
    });
  }

  private async findActiveOrThrow(id: string): Promise<AdminBrandRecord> {
    const brand = await this.brandsRepository.findById(id);
    if (!brand || brand.deletedAt) {
      throw AppError.notFound('Brand not found');
    }
    return brand;
  }

  private async assertNameAvailable(name: string): Promise<void> {
    if (await this.brandsRepository.findByName(name)) {
      throw AppError.conflict('A brand with this name already exists');
    }
  }

  private async assertSlugAvailable(slug: string): Promise<void> {
    if (await this.brandsRepository.findBySlug(slug)) {
      throw AppError.conflict('A brand with this slug already exists');
    }
  }
}

function mapConflict(error: unknown): unknown {
  return isUniqueConstraintError(error) ? AppError.conflict('A brand with the same name or slug already exists') : error;
}

function brandSnapshot(brand: AdminBrandRecord) {
  return { name: brand.name, slug: brand.slug, isActive: brand.isActive, sortOrder: brand.sortOrder };
}

function toBrandResponse(brand: AdminBrandRecord): AdminBrandResponse {
  return {
    id: brand.id,
    name: brand.name,
    slug: brand.slug,
    logoUrl: brand.logoUrl,
    bannerUrl: brand.bannerUrl,
    tagline: brand.tagline,
    description: brand.description,
    sortOrder: brand.sortOrder,
    isActive: brand.isActive,
    productCount: brand._count.products,
    createdAt: brand.createdAt,
    updatedAt: brand.updatedAt,
  };
}

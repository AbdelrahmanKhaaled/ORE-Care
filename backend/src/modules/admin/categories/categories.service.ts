import { AppError } from '../../../common/errors/AppError.js';
import { generateUuidV7 } from '../../../common/utils/uuid.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type { AdminCategoryResponse, Paginated } from '../admin.types.js';
import { isUniqueConstraintError, resolveSlug, toPagination, toSkipTake } from '../admin.utils.js';
import type {
  CategoryListQueryInput,
  CreateCategoryBodyInput,
  UpdateCategoryBodyInput,
} from '../admin.validation.js';
import type { AdminCategoriesRepository, AdminCategoryRecord } from './categories.repository.js';

const CATEGORY_SLUG_MAX = 120;
/** Guards against corrupted hierarchies when walking up the parent chain. */
const MAX_DEPTH = 50;

export class AdminCategoriesService {
  constructor(
    private readonly categoriesRepository: AdminCategoriesRepository,
    private readonly auditService: AuditService,
  ) {}

  async listCategories(query: CategoryListQueryInput): Promise<Paginated<AdminCategoryResponse>> {
    const { items, total } = await this.categoriesRepository.listCategories({
      ...toSkipTake(query),
      search: query.search,
      parentId: query.parentId,
      isActive: query.isActive,
    });
    return { items: items.map(toCategoryResponse), pagination: toPagination(query, total) };
  }

  async getCategory(id: string): Promise<AdminCategoryResponse> {
    return toCategoryResponse(await this.findActiveOrThrow(id));
  }

  async createCategory(input: CreateCategoryBodyInput, audit: AuditActorContext): Promise<AdminCategoryResponse> {
    const slug = resolveSlug(input.slug, input.name, CATEGORY_SLUG_MAX);
    await this.assertSlugAvailable(slug);
    if (input.parentId) {
      await this.assertParentExists(input.parentId);
    }

    try {
      const created = await this.categoriesRepository.create(generateUuidV7(), {
        name: input.name,
        slug,
        parentId: input.parentId ?? null,
        description: input.description ?? null,
        imageUrl: input.imageUrl ?? null,
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      });
      const response = toCategoryResponse(created);
      await this.auditService.log({
        ...audit,
        action: 'CATEGORY_CREATED',
        module: 'CATEGORIES',
        entityType: 'Category',
        entityId: response.id,
        newValue: { name: response.name, slug: response.slug, isActive: response.isActive },
      });
      return response;
    } catch (error) {
      throw mapConflict(error);
    }
  }

  async updateCategory(
    id: string,
    input: UpdateCategoryBodyInput,
    audit: AuditActorContext,
  ): Promise<AdminCategoryResponse> {
    const existing = await this.findActiveOrThrow(id);

    if (input.slug !== undefined && input.slug !== existing.slug) {
      await this.assertSlugAvailable(input.slug);
    }
    if (input.parentId) {
      await this.assertParentExists(input.parentId);
      await this.assertNoCycle(id, input.parentId);
    }

    try {
      const updated = await this.categoriesRepository.update(id, input);
      const response = toCategoryResponse(updated);
      await this.auditService.log({
        ...audit,
        action: 'CATEGORY_UPDATED',
        module: 'CATEGORIES',
        entityType: 'Category',
        entityId: response.id,
        oldValue: { name: existing.name, slug: existing.slug, isActive: existing.isActive },
        newValue: { name: response.name, slug: response.slug, isActive: response.isActive },
      });
      return response;
    } catch (error) {
      throw mapConflict(error);
    }
  }

  async deleteCategory(id: string, audit: AuditActorContext): Promise<void> {
    const existing = await this.findActiveOrThrow(id);
    if (existing._count.children > 0) {
      throw AppError.conflict('Category has sub-categories; move or delete them first');
    }
    await this.categoriesRepository.softDelete(id);
    await this.auditService.log({
      ...audit,
      action: 'CATEGORY_DELETED',
      module: 'CATEGORIES',
      entityType: 'Category',
      entityId: id,
      oldValue: { name: existing.name, slug: existing.slug },
    });
  }

  private async findActiveOrThrow(id: string): Promise<AdminCategoryRecord> {
    const category = await this.categoriesRepository.findById(id);
    if (!category || category.deletedAt) {
      throw AppError.notFound('Category not found');
    }
    return category;
  }

  private async assertSlugAvailable(slug: string): Promise<void> {
    if (await this.categoriesRepository.findBySlug(slug)) {
      throw AppError.conflict('A category with this slug already exists');
    }
  }

  private async assertParentExists(parentId: string): Promise<void> {
    const parent = await this.categoriesRepository.findParentId(parentId);
    if (!parent || parent.deletedAt) {
      throw AppError.badRequest('Parent category not found');
    }
  }

  /** Rejects moving a category under itself or one of its descendants. */
  private async assertNoCycle(categoryId: string, parentId: string): Promise<void> {
    let current: string | null = parentId;
    for (let depth = 0; current && depth < MAX_DEPTH; depth += 1) {
      if (current === categoryId) {
        throw AppError.badRequest('A category cannot be its own ancestor');
      }
      current = (await this.categoriesRepository.findParentId(current))?.parentId ?? null;
    }
  }
}

function mapConflict(error: unknown): unknown {
  return isUniqueConstraintError(error)
    ? AppError.conflict('A category with the same slug or name under this parent already exists')
    : error;
}

function toCategoryResponse(category: AdminCategoryRecord): AdminCategoryResponse {
  return {
    id: category.id,
    parentId: category.parentId,
    parent: category.parent ? { id: category.parent.id, name: category.parent.name } : null,
    name: category.name,
    slug: category.slug,
    description: category.description,
    imageUrl: category.imageUrl,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
    productCount: category._count.productCategories,
    childCount: category._count.children,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

import { AppError } from '../../../common/errors/AppError.js';
import type { AdminCategoryResponse, Paginated } from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { CategoryListQueryInput } from '../admin.validation.js';
import type { AdminCategoriesRepository, AdminCategoryRecord } from './categories.repository.js';

/** Read-only: the category hierarchy comes from INBUCO. */
export class AdminCategoriesService {
  constructor(private readonly categoriesRepository: AdminCategoriesRepository) {}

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
    const category = await this.categoriesRepository.findById(id);
    if (!category || category.deletedAt) {
      throw AppError.notFound('Category not found');
    }
    return toCategoryResponse(category);
  }
}

function toCategoryResponse(category: AdminCategoryRecord): AdminCategoryResponse {
  return {
    id: category.id,
    erpExternalId: category.erpExternalId,
    erpCode: category.erpCode,
    parentId: category.parentId,
    parent: category.parent ? { id: category.parent.id, name: category.parent.name } : null,
    name: category.name,
    nameAr: category.nameAr,
    nameEn: category.nameEn,
    slug: category.slug,
    description: category.description,
    imageUrl: category.imageUrl,
    sortOrder: category.sortOrder,
    isActive: category.isActive,
    productCount: category._count.productCategories,
    childCount: category._count.children,
    erpUpdatedAt: category.erpUpdatedAt,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt,
  };
}

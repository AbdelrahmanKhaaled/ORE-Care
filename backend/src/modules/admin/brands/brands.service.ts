import { AppError } from '../../../common/errors/AppError.js';
import type { AdminBrandResponse, Paginated } from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { BrandListQueryInput } from '../admin.validation.js';
import type { AdminBrandRecord, AdminBrandsRepository } from './brands.repository.js';

/** Read-only: brands come from INBUCO product data. */
export class AdminBrandsService {
  constructor(private readonly brandsRepository: AdminBrandsRepository) {}

  async listBrands(query: BrandListQueryInput): Promise<Paginated<AdminBrandResponse>> {
    const { items, total } = await this.brandsRepository.listBrands({
      ...toSkipTake(query),
      search: query.search,
      isActive: query.isActive,
    });
    return { items: items.map(toBrandResponse), pagination: toPagination(query, total) };
  }

  async getBrand(id: string): Promise<AdminBrandResponse> {
    const brand = await this.brandsRepository.findById(id);
    if (!brand || brand.deletedAt) {
      throw AppError.notFound('Brand not found');
    }
    return toBrandResponse(brand);
  }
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

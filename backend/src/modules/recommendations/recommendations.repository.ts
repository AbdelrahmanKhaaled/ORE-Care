import type { Prisma } from '../../generated/prisma/client.js';
import { ProductStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { CandidateTargets } from './recommendations.types.js';

/** Upper bound on products loaded for scoring in one request. */
export const MAX_CANDIDATE_PRODUCTS = 500;

const labelSelect = { id: true, code: true, name: true } satisfies Prisma.SkinTypeSelect;

const activeCategoryWhere = { isActive: true, deletedAt: null } satisfies Prisma.CategoryWhereInput;

const candidateProductSelect = {
  id: true,
  name: true,
  nameAr: true,
  nameEn: true,
  sizeValue: true,
  sizeUnit: true,
  slug: true,
  shortDescription: true,
  keyIngredient: true,
  isFeatured: true,
  ratingAvg: true,
  ratingCount: true,
  purchaseCount: true,
  brand: { select: { id: true, name: true, slug: true } },
  categories: {
    where: { category: activeCategoryWhere },
    select: { category: { select: { id: true, name: true, nameAr: true, nameEn: true, slug: true } } },
  },
  images: {
    select: { url: true },
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
    take: 1,
  },
  sku: true,
  regularPrice: true,
  salePrice: true,
  compareAtPrice: true,
  currency: true,
  inventory: { select: { erpAvailable: true, reservedQuantity: true } },
  skinTypes: { select: { skinTypeId: true } },
  // Merged (alias) concerns are ignored: every product tagged with one also carries the canonical concern.
  skinConcerns: { where: { skinConcern: { canonicalId: null } }, select: { skinConcernId: true } },
  beautyGoals: { select: { beautyGoal: { select: labelSelect } } },
} satisfies Prisma.ProductSelect;

export type CandidateProductRecord = Prisma.ProductGetPayload<{ select: typeof candidateProductSelect }>;

export interface CandidateFilters {
  categorySlugs?: string[];
  brandSlug?: string;
}

export class RecommendationsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * ACTIVE, non-deleted products that relate to
   * at least one of the target skin types, concerns or goals.
   */
  async getCandidateProducts(
    targets: CandidateTargets,
    filters: CandidateFilters = {},
  ): Promise<CandidateProductRecord[]> {
    const relevance: Prisma.ProductWhereInput[] = [];
    if (targets.skinTypeIds.length > 0) {
      relevance.push({ skinTypes: { some: { skinTypeId: { in: targets.skinTypeIds } } } });
    }
    if (targets.concernIds.length > 0) {
      relevance.push({ skinConcerns: { some: { skinConcernId: { in: targets.concernIds } } } });
    }
    if (targets.goalIds.length > 0) {
      relevance.push({ beautyGoals: { some: { beautyGoalId: { in: targets.goalIds } } } });
    }
    if (relevance.length === 0) return [];

    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      deletedAt: null,
      OR: relevance,
      // Only what can pass the customer's checks afterwards, so unusable products do not take up the limit.
      intelligence: { is: { recommendationEnabled: true, careClass: { not: 'UNCLASSIFIED' } } },
      // The service checks allergies completely; this only saves loading products that are known to contain one.
      ...(targets.allergenIds.length > 0 && {
        NOT: {
          OR: [
            { allergens: { some: { ingredientId: { in: targets.allergenIds } } } },
            { intelligenceIngredients: { some: { ingredientId: { in: targets.allergenIds } } } },
          ],
        },
      }),
      ...(filters.categorySlugs !== undefined && {
        categories: { some: { category: { slug: { in: filters.categorySlugs }, ...activeCategoryWhere } } },
      }),
      ...(filters.brandSlug !== undefined && {
        brand: { slug: filters.brandSlug, isActive: true, deletedAt: null },
      }),
    };

    return this.prisma.product.findMany({
      where,
      orderBy: [{ isFeatured: 'desc' }, { ratingAvg: 'desc' }, { id: 'asc' }],
      take: MAX_CANDIDATE_PRODUCTS,
      select: candidateProductSelect,
    });
  }

  async getProductsByCategories(
    targets: CandidateTargets,
    categorySlugs: string[],
  ): Promise<CandidateProductRecord[]> {
    return this.getCandidateProducts(targets, { categorySlugs });
  }

  async getProductsByBrand(targets: CandidateTargets, brandSlug: string): Promise<CandidateProductRecord[]> {
    return this.getCandidateProducts(targets, { brandSlug });
  }
}

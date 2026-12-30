import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import { isAdult } from '../skin-profile/activity-permission.js';
import type { SkinProfileContext, SkinProfileContextService } from '../skin-profile/skin-profile-context.service.js';
import type { CandidatesRepository } from './candidates.repository.js';
import { personalExclusions } from './personal-eligibility.js';
import type {
  CandidateProductRecord,
  RecommendationsRepository,
} from './recommendations.repository.js';
import type {
  CandidateTargets,
  RecommendationCandidate,
  RecommendationProvider,
  RecommendationSkinProfile,
  RecommendationsResponse,
  RecommendedProduct,
} from './recommendations.types.js';
import type { RecommendationsQueryInput } from './recommendations.validation.js';

export class RecommendationsService {
  constructor(
    private readonly recommendationsRepository: RecommendationsRepository,
    private readonly provider: RecommendationProvider,
    private readonly profiles: SkinProfileContextService,
    private readonly intelligence: Pick<ProductIntelligenceService, 'loadRoutineIntelligence'>,
    private readonly candidates: Pick<CandidatesRepository, 'activeSkinTypeIds'>,
  ) {}

  /**
   * Ranks ACTIVE products for the user from the answers in their skin profile. Users without a profile,
   * who did not allow personal suggestions, or who are under 18 or of unknown age, get no items. Skin analyses are never read. Products must pass the same
   * checks as in every other personal choice, so nothing is returned while a declared allergy cannot be checked.
   */
  async getRecommendations(userId: string, query: RecommendationsQueryInput): Promise<RecommendationsResponse> {
    const context = await this.profiles.getContext(userId);
    // This endpoint is older than the choice. Customers who were never asked keep it; the newer sections need a yes.
    if (!context || !isAdult(context.ageRange) || !(context.personalization.allowed || context.personalization.neverAsked)) {
      return this.paginate([], new Map(), query, { skinProfile: false, skinAnalysis: false });
    }

    const profile = toEngineProfile(context);
    const products = await this.suitable(await this.fetchCandidates(buildTargets(profile, context.allergies.ingredientIds), query), context);
    const ranked = await this.provider.generate({
      profile,
      products: products.map(toEngineCandidate),
    });

    const productsById = new Map(products.map((p) => [p.id, p]));
    return this.paginate(ranked, productsById, query, { skinProfile: true, skinAnalysis: false });
  }

  private async suitable(products: CandidateProductRecord[], context: SkinProfileContext): Promise<CandidateProductRecord[]> {
    if (products.length === 0) return [];
    const [{ products: known }, skinTypeIds] = await Promise.all([this.intelligence.loadRoutineIntelligence(products.map((p) => p.id)), this.candidates.activeSkinTypeIds()]);
    return products.filter(({ id }) => {
      const data = known.get(id);
      return data !== undefined && personalExclusions(data, context, skinTypeIds).length === 0;
    });
  }

  private fetchCandidates(targets: CandidateTargets, query: RecommendationsQueryInput) {
    if (query.category !== undefined && query.brand !== undefined) {
      return this.recommendationsRepository.getCandidateProducts(targets, {
        categorySlugs: [query.category],
        brandSlug: query.brand,
      });
    }
    if (query.category !== undefined) {
      return this.recommendationsRepository.getProductsByCategories(targets, [query.category]);
    }
    if (query.brand !== undefined) {
      return this.recommendationsRepository.getProductsByBrand(targets, query.brand);
    }
    return this.recommendationsRepository.getCandidateProducts(targets);
  }

  private paginate(
    ranked: Array<{ productId: string; score: number; reasons: string[] }>,
    productsById: Map<string, CandidateProductRecord>,
    query: RecommendationsQueryInput,
    basedOn: RecommendationsResponse['basedOn'],
  ): RecommendationsResponse {
    const known = ranked.filter((r) => productsById.has(r.productId));
    const start = (query.page - 1) * query.limit;

    return {
      items: known.slice(start, start + query.limit).map((r) => ({
        product: toRecommendedProduct(productsById.get(r.productId) as CandidateProductRecord),
        score: r.score,
        reasons: r.reasons,
      })),
      basedOn,
      pagination: {
        page: query.page,
        limit: query.limit,
        total: known.length,
        totalPages: Math.ceil(known.length / query.limit),
      },
    };
  }
}

function toEngineProfile({ skinType, concerns, goals }: SkinProfileContext): RecommendationSkinProfile {
  return { skinType: skinType.value, concerns: concerns.values, goals: goals.values };
}

function buildTargets(profile: RecommendationSkinProfile, allergenIds: string[]): CandidateTargets {
  return {
    skinTypeIds: profile.skinType ? [profile.skinType.id] : [],
    concernIds: profile.concerns.map((c) => c.id),
    goalIds: profile.goals.map((g) => g.id),
    allergenIds,
  };
}

function toEngineCandidate(product: CandidateProductRecord): RecommendationCandidate {
  return {
    productId: product.id,
    name: product.name,
    skinTypeIds: product.skinTypes.map((s) => s.skinTypeId),
    concernIds: product.skinConcerns.map((c) => c.skinConcernId),
    goals: product.beautyGoals.map((g) => g.beautyGoal),
    isFeatured: product.isFeatured,
    ratingAvg: Number(product.ratingAvg),
    purchaseCount: product.purchaseCount,
  };
}

function toRecommendedProduct(product: CandidateProductRecord): RecommendedProduct {
  const pricing = resolveProductPricing(product);
  const sellable = Math.max(0, (product.inventory?.erpAvailable ?? 0) - (product.inventory?.reservedQuantity ?? 0));
  return {
    id: product.id,
    name: product.name,
    nameAr: product.nameAr,
    nameEn: product.nameEn,
    sizeValue: product.sizeValue === null || product.sizeValue === undefined ? null : Number(product.sizeValue),
    sizeUnit: product.sizeUnit ?? null,
    slug: product.slug,
    shortDescription: product.shortDescription,
    keyIngredient: product.keyIngredient,
    sku: product.sku,
    brand: product.brand,
    categories: product.categories.map((c) => c.category),
    primaryImage: product.images[0]?.url ?? null,
    price: pricing.price,
    regularPrice: pricing.regularPrice,
    salePrice: pricing.salePrice,
    compareAtPrice: pricing.compareAtPrice,
    onSale: pricing.onSale,
    currency: product.currency,
    inStock: sellable > 0,
    availableQuantity: sellable,
    ratingAvg: Number(product.ratingAvg),
    ratingCount: product.ratingCount,
  };
}

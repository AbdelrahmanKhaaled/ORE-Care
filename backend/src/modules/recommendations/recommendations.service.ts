import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { StoredAnalysisOutput } from '../skin-analysis/skin-analysis.types.js';
import { METRIC_GOAL_CODES, SCORING_RULES } from './recommendation.engine.js';
import type {
  CandidateProductRecord,
  LatestAnalysisRecord,
  RecommendationProfileRecord,
  RecommendationsRepository,
} from './recommendations.repository.js';
import type {
  CandidateTargets,
  RecommendationAnalysis,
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
  ) {}

  /**
   * Ranks ACTIVE products for the user from their skin profile and, when available,
   * their latest completed skin analysis. Users without a skin profile get no items.
   */
  async getRecommendations(userId: string, query: RecommendationsQueryInput): Promise<RecommendationsResponse> {
    const profileRecord = await this.recommendationsRepository.getUserSkinProfile(userId);
    if (!profileRecord) {
      return this.paginate([], new Map(), query, { skinProfile: false, skinAnalysis: false });
    }

    const profile = toEngineProfile(profileRecord);
    const analysisRecord = await this.recommendationsRepository.getLatestAnalysis(userId);
    const analysis = analysisRecord ? toEngineAnalysis(analysisRecord) : null;

    const products = await this.fetchCandidates(buildTargets(profile, analysis), query);
    const ranked = await this.provider.generate({
      profile,
      analysis,
      products: products.map(toEngineCandidate),
    });

    const productsById = new Map(products.map((p) => [p.id, p]));
    return this.paginate(ranked, productsById, query, { skinProfile: true, skinAnalysis: analysis !== null });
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

function toEngineProfile(record: RecommendationProfileRecord): RecommendationSkinProfile {
  const response = record.currentResponse;
  return {
    skinType: response.skinType,
    concerns: response.concerns.map((c) => c.skinConcern),
    goals: response.goals.map((g) => g.beautyGoal),
  };
}

function toEngineAnalysis(record: LatestAnalysisRecord): RecommendationAnalysis {
  const result = parseStoredResult(record.rawOutput);
  return {
    skinType: result?.skinType ?? null,
    concerns: result?.concerns ?? [],
    metrics: record.metrics,
  };
}

function parseStoredResult(raw: Prisma.JsonValue | null): StoredAnalysisOutput['result'] | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const result = (raw as Record<string, unknown>).result;
  if (typeof result !== 'object' || result === null) return null;
  const { skinType, concerns } = result as Record<string, unknown>;
  if (typeof skinType !== 'object' || skinType === null || !Array.isArray(concerns)) return null;
  return result as StoredAnalysisOutput['result'];
}

function buildTargets(profile: RecommendationSkinProfile, analysis: RecommendationAnalysis | null): CandidateTargets {
  const unique = (values: string[]) => [...new Set(values)];
  return {
    skinTypeIds: unique([profile.skinType.id, ...(analysis?.skinType ? [analysis.skinType.id] : [])]),
    concernIds: unique([...profile.concerns, ...(analysis?.concerns ?? [])].map((c) => c.id)),
    goalIds: unique(profile.goals.map((g) => g.id)),
    goalCodes: unique(
      (analysis?.metrics ?? [])
        .filter((m) => m.score < SCORING_RULES.weakMetricThreshold)
        .map((m) => METRIC_GOAL_CODES[m.metric]),
    ),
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

import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { ProductRelationType } from '../../generated/prisma/enums.js';
import type { RecommendationConfig } from './recommendation-settings.js';
import type { ProductTraits } from './similarity.js';

export interface CandidateTraits extends ProductTraits {
  /** 0 to 1. */
  popularity: number;
  /** The administrator's priority, 0 to 1. */
  priority: number;
  inStock: boolean;
}

/** What every customer may be shown: on sale, in stock and not switched off for recommendations. */
const AVAILABLE = Prisma.sql`p.status = 'ACTIVE' AND p.deleted_at IS NULL AND i.erp_available > i.reserved_quantity AND COALESCE(pi.recommendation_enabled, 1) = 1`;
const PRODUCTS = Prisma.sql`products p JOIN inventory i ON i.product_id = p.id LEFT JOIN product_intelligence pi ON pi.product_id = p.id LEFT JOIN product_recommendation_stats s ON s.product_id = p.id`;
const BY_POPULARITY = Prisma.sql`COALESCE(s.popularity_score, 0) DESC, p.id`;

interface TraitRow {
  id: string; brandId: string | null; regularPrice: Prisma.Decimal; salePrice: Prisma.Decimal | null;
  erpAvailable: number | null; reservedQuantity: number | null; careClass: ProductTraits['careClass'] | null; stepId: string | null; adminPriority: number | null; popularity: Prisma.Decimal | null;
  /** JSON arrays; null when there are none. */
  categoryIds: string[] | string | null; skinTypeIds: string[] | string | null; concernIds: string[] | string | null; goalIds: string[] | string | null;
}
const idList = (value: string[] | string | null): string[] => (value === null ? [] : typeof value === 'string' ? (JSON.parse(value) as string[]) : value).sort();

/**
 * Finds possible products. Every list is limited by the database and has a fixed order, so the number of queries and rows
 * does not grow with the catalogue. Nothing is ranked for a customer here.
 */
export class CandidatesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private async ids(query: Prisma.Sql): Promise<string[]> {
    return (await this.prisma.$queryRaw<Array<{ id: string }>>(query)).map((row) => row.id);
  }

  /** Bought and kept in the popularity window. A product that was never sold is not popular, whatever its rating. */
  popular(limit: number, within: Prisma.Sql = Prisma.empty): Promise<string[]> {
    return this.ids(Prisma.sql`
      SELECT p.id FROM product_recommendation_stats s JOIN products p ON p.id = s.product_id JOIN inventory i ON i.product_id = p.id LEFT JOIN product_intelligence pi ON pi.product_id = p.id
      WHERE s.order_count > 0 AND ${AVAILABLE} ${within} ORDER BY s.popularity_score DESC, s.product_id LIMIT ${limit}`);
  }

  featured(limit: number): Promise<string[]> {
    return this.ids(Prisma.sql`SELECT p.id FROM ${PRODUCTS} WHERE p.is_featured = 1 AND ${AVAILABLE} ORDER BY ${BY_POPULARITY} LIMIT ${limit}`);
  }

  newest(limit: number): Promise<string[]> {
    return this.ids(Prisma.sql`SELECT p.id FROM ${PRODUCTS} WHERE ${AVAILABLE} ORDER BY p.created_at DESC, p.id LIMIT ${limit}`);
  }

  prioritised(limit: number): Promise<string[]> {
    return this.ids(Prisma.sql`
      SELECT p.id FROM product_intelligence pi JOIN products p ON p.id = pi.product_id JOIN inventory i ON i.product_id = p.id
      WHERE pi.admin_priority > 0 AND ${AVAILABLE} ORDER BY pi.admin_priority DESC, pi.product_id LIMIT ${limit}`);
  }

  async inCategories(categoryIds: readonly string[], limit: number): Promise<string[]> {
    if (categoryIds.length === 0) return [];
    return this.ids(Prisma.sql`
      SELECT p.id FROM (SELECT DISTINCT c.product_id FROM product_categories c WHERE c.category_id IN (${Prisma.join([...categoryIds])})) k
      JOIN products p ON p.id = k.product_id JOIN inventory i ON i.product_id = p.id LEFT JOIN product_intelligence pi ON pi.product_id = p.id LEFT JOIN product_recommendation_stats s ON s.product_id = p.id
      WHERE ${AVAILABLE} ORDER BY ${BY_POPULARITY} LIMIT ${limit}`);
  }

  async ofBrands(brandIds: readonly string[], limit: number): Promise<string[]> {
    if (brandIds.length === 0) return [];
    return this.ids(Prisma.sql`SELECT p.id FROM ${PRODUCTS} WHERE p.brand_id IN (${Prisma.join([...brandIds])}) AND ${AVAILABLE} ORDER BY ${BY_POPULARITY} LIMIT ${limit}`);
  }

  async ofStep(stepId: string | null, limit: number): Promise<string[]> {
    if (!stepId) return [];
    return this.ids(Prisma.sql`SELECT p.id FROM ${PRODUCTS} WHERE pi.routine_step_id = ${stepId} AND ${AVAILABLE} ORDER BY ${BY_POPULARITY} LIMIT ${limit}`);
  }

  /**
   * Approved face skincare that shares the most with the answers. Ordering by matches in the database means that a large
   * catalogue is not cut off before the best products are seen.
   */
  async matching(answers: { skinTypeId: string | null; concernIds: string[]; goalIds: string[]; generalCareOnly: boolean }, limit: number): Promise<string[]> {
    const { skinTypeId, concernIds, goalIds, generalCareOnly } = answers;
    const matches = [
      ...(concernIds.length > 0 ? [Prisma.sql`(SELECT COUNT(*) FROM product_skin_concerns x WHERE x.product_id = p.id AND x.skin_concern_id IN (${Prisma.join(concernIds)}))`] : []),
      ...(goalIds.length > 0 ? [Prisma.sql`(SELECT COUNT(*) FROM product_beauty_goals x WHERE x.product_id = p.id AND x.beauty_goal_id IN (${Prisma.join(goalIds)}))`] : []),
    ];
    return this.ids(Prisma.sql`
      SELECT p.id FROM ${PRODUCTS}
      WHERE pi.care_class = 'FACE_SKINCARE' AND pi.review_status = 'APPROVED' AND pi.approved_safety_version = pi.safety_version AND ${AVAILABLE}
        ${generalCareOnly ? Prisma.sql`AND pi.general_care = 'SUITABLE'` : Prisma.empty}
        ${skinTypeId ? Prisma.sql`AND EXISTS (SELECT 1 FROM product_skin_types t WHERE t.product_id = p.id AND t.skin_type_id = ${skinTypeId})` : Prisma.empty}
      ORDER BY ${matches.length > 0 ? Prisma.sql`${Prisma.join(matches, ' + ')} DESC,` : Prisma.empty} ${BY_POPULARITY} LIMIT ${limit}`);
  }

  /** Products an administrator linked to any of these, best first. Links work in both directions. */
  async linked(productIds: readonly string[], type: ProductRelationType, limit: number): Promise<Array<{ of: string; id: string }>> {
    if (productIds.length === 0) return [];
    const ids = [...productIds];
    const rows = await this.prisma.productRelation.findMany({
      where: { type, isActive: true, OR: [{ productId: { in: ids } }, { relatedProductId: { in: ids } }] },
      orderBy: [{ priority: 'desc' }, { pairKey: 'asc' }], take: limit, select: { productId: true, relatedProductId: true },
    });
    const wanted = new Set(ids);
    return rows.flatMap((row) => [
      ...(wanted.has(row.productId) ? [{ of: row.productId, id: row.relatedProductId }] : []),
      ...(wanted.has(row.relatedProductId) ? [{ of: row.relatedProductId, id: row.productId }] : []),
    ]);
  }

  /** Only pairs with enough evidence. The limits are applied when reading, so a change of the settings counts at once. */
  async boughtTogether(productIds: readonly string[], rules: RecommendationConfig['boughtTogether'], limit: number): Promise<string[]> {
    if (productIds.length === 0) return [];
    const rows = await this.prisma.productCopurchase.findMany({
      where: { productId: { in: [...productIds] }, orderCount: { gte: rules.minOrders }, customerCount: { gte: rules.minCustomers }, lift: { gte: rules.minLift } },
      orderBy: [{ confidence: 'desc' }, { lift: 'desc' }, { relatedProductId: 'asc' }], take: limit, select: { relatedProductId: true },
    });
    return [...new Set(rows.map((row) => row.relatedProductId))];
  }

  /** Categories next to the given ones: same parent, or parent and child. */
  async neighbours(categoryIds: readonly string[]): Promise<string[]> {
    if (categoryIds.length === 0) return [];
    const own = await this.prisma.category.findMany({ where: { id: { in: [...categoryIds] } }, select: { id: true, parentId: true } });
    const parents = own.flatMap((category) => (category.parentId ? [category.parentId] : []));
    const rows = await this.prisma.category.findMany({
      where: { isActive: true, deletedAt: null, id: { notIn: [...categoryIds] }, OR: [{ parentId: { in: [...parents, ...categoryIds] } }, { id: { in: parents } }] }, orderBy: { id: 'asc' }, take: 30, select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Of these, the ones that may be recommended now. */
  async available(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    return new Set(await this.ids(Prisma.sql`SELECT p.id FROM ${PRODUCTS} WHERE p.id IN (${Prisma.join([...new Set(ids)])}) AND ${AVAILABLE}`));
  }

  /** Which of these are recorded as containing, or possibly containing, one of the ingredients. */
  async containing(ids: readonly string[], ingredientIds: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0 || ingredientIds.length === 0) return new Set();
    const where = { productId: { in: [...ids] }, ingredientId: { in: [...ingredientIds] } };
    const [listed, allergens] = await Promise.all([
      this.prisma.productIngredient.findMany({ where, select: { productId: true } }),
      this.prisma.productAllergen.findMany({ where, select: { productId: true } }),
    ]);
    return new Set([...listed, ...allergens].map((row) => row.productId));
  }

  /** One query instead of one per relation: a page asks for this several times at once, and every query needs a connection. */
  async traits(ids: readonly string[]): Promise<Map<string, CandidateTraits>> {
    const rows = ids.length === 0 ? [] : await this.prisma.$queryRaw<TraitRow[]>(Prisma.sql`
      SELECT p.id, p.brand_id AS brandId, p.regular_price AS regularPrice, p.sale_price AS salePrice, i.erp_available AS erpAvailable, i.reserved_quantity AS reservedQuantity,
        pi.care_class AS careClass, pi.routine_step_id AS stepId, pi.admin_priority AS adminPriority, s.popularity_score AS popularity,
        (SELECT JSON_ARRAYAGG(x.category_id) FROM product_categories x JOIN categories c ON c.id = x.category_id WHERE x.product_id = p.id AND c.is_active = 1 AND c.deleted_at IS NULL) AS categoryIds,
        (SELECT JSON_ARRAYAGG(x.skin_type_id) FROM product_skin_types x WHERE x.product_id = p.id) AS skinTypeIds,
        (SELECT JSON_ARRAYAGG(x.skin_concern_id) FROM product_skin_concerns x JOIN skin_concerns c ON c.id = x.skin_concern_id WHERE x.product_id = p.id AND c.canonical_id IS NULL) AS concernIds,
        (SELECT JSON_ARRAYAGG(x.beauty_goal_id) FROM product_beauty_goals x WHERE x.product_id = p.id) AS goalIds
      FROM products p LEFT JOIN inventory i ON i.product_id = p.id LEFT JOIN product_intelligence pi ON pi.product_id = p.id LEFT JOIN product_recommendation_stats s ON s.product_id = p.id
      WHERE p.id IN (${Prisma.join([...new Set(ids)])}) ORDER BY p.id`);
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          brandId: row.brandId,
          categoryIds: idList(row.categoryIds),
          stepId: row.stepId,
          careClass: row.careClass ?? 'UNCLASSIFIED',
          concernIds: idList(row.concernIds),
          goalIds: idList(row.goalIds),
          skinTypeIds: idList(row.skinTypeIds),
          priceCents: Math.round(resolveProductPricing(row).price * 100),
          popularity: Number(row.popularity ?? 0),
          priority: Math.min(100, Math.max(0, row.adminPriority ?? 0)) / 100,
          inStock: (row.erpAvailable ?? 0) > (row.reservedQuantity ?? 0),
        },
      ]),
    );
  }

  async activeSkinTypeIds(): Promise<string[]> {
    return (await this.prisma.skinType.findMany({ where: { isActive: true }, orderBy: { id: 'asc' }, select: { id: true } })).map((row) => row.id);
  }
}

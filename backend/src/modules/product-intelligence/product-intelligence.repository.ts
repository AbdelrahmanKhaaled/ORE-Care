import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { computeCompleteness, encodeMissing } from './product-intelligence.rules.js';
import type { ActiveRule, IntelligenceField, IntelligenceState } from './product-intelligence.types.js';
import type { IntelligenceListFilters } from './product-intelligence.validation.js';

export type IntelligenceDb = PrismaClient | Prisma.TransactionClient;

const actorSelect = { select: { id: true, fullName: true } } as const;
const optionSelect = { id: true, code: true, name: true, nameAr: true, nameEn: true, isActive: true } as const;
const relatedProductSelect = {
  select: {
    id: true,
    name: true,
    nameAr: true,
    nameEn: true,
    sku: true,
    status: true,
    deletedAt: true,
    intelligenceIngredients: {
      select: { ingredientId: true, ingredient: { select: { groups: { select: { groupId: true, group: { select: { isActive: true } } } } } } },
    },
  },
} as const;

const productSelect = {
  id: true,
  name: true,
  nameAr: true,
  nameEn: true,
  sku: true,
  status: true,
  deletedAt: true,
  ingredients: true,
  howToUse: true,
  skinTypes: { select: { skinType: { select: optionSelect } } },
  // Merged concerns are represented by their canonical option, which every such product also carries.
  skinConcerns: { where: { skinConcern: { canonicalId: null } }, select: { skinConcern: { select: optionSelect } } },
  beautyGoals: { select: { beautyGoal: { select: optionSelect } } },
  intelligence: {
    include: { routineStep: true, createdBy: actorSelect, updatedBy: actorSelect, reviewedBy: actorSelect },
  },
  intelligenceIngredients: {
    orderBy: [{ sortOrder: 'asc' }, { ingredientId: 'asc' }],
    select: {
      ingredientId: true,
      isKey: true,
      ingredient: {
        select: {
          id: true,
          nameEn: true,
          nameAr: true,
          isAllergen: true,
          isActive: true,
          warningAr: true,
          warningEn: true,
          groups: { select: { groupId: true, group: { select: { isActive: true } } } },
        },
      },
    },
  },
  allergens: {
    orderBy: [{ ingredientId: 'asc' }],
    select: {
      ingredientId: true,
      presence: true,
      ingredient: { select: { id: true, nameEn: true, nameAr: true, isAllergen: true, isActive: true } },
    },
  },
} satisfies Prisma.ProductSelect;

export type ProductRecord = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

/** Facts for the rules, without names, texts of the catalogue and who changed what. */
type JsonList<T> = T[] | string | null;
const listOf = <T>(value: JsonList<T>): T[] => (value === null ? [] : typeof value === 'string' ? (JSON.parse(value) as T[]) : value);
interface EvaluationRow {
  id: string;
  status: ProductRecord['status'];
  deletedAt: Date | null;
  skinTypeIds: JsonList<string>;
  concernIds: JsonList<string>;
  goalIds: JsonList<string>;
  ingredients: JsonList<{ id: string; key: number; at: number }>;
  allergens: JsonList<{ id: string; presence: ProductRecord['allergens'][number]['presence'] }>;
}
const GROUP_SIZE = 500;
const inGroups = <T>(items: T[]): T[][] => Array.from({ length: Math.ceil(items.length / GROUP_SIZE) }, (_, n) => items.slice(n * GROUP_SIZE, (n + 1) * GROUP_SIZE));
const ascending = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Fact<K extends string> = Record<K, { id: string; isActive: boolean }>;
type EvaluatedIntelligence = Prisma.ProductIntelligenceGetPayload<{ include: { routineStep: { select: { id: true; code: true; isActive: true } } } }>;
/** What the rules need to know about a product. Every `ProductRecord` is one. */
export interface EvaluationRecord {
  id: string;
  status: ProductRecord['status'];
  deletedAt: Date | null;
  skinTypes: Array<Fact<'skinType'>>;
  skinConcerns: Array<Fact<'skinConcern'>>;
  beautyGoals: Array<Fact<'beautyGoal'>>;
  intelligence: EvaluatedIntelligence | null;
  intelligenceIngredients: Array<{ ingredientId: string; isKey: boolean; ingredient: { groups: Array<{ groupId: string; group: { isActive: boolean } }> } }>;
  allergens: Array<Pick<ProductRecord['allergens'][number], 'ingredientId' | 'presence'>>;
}
export type RelatedProductRecord = Prisma.ProductGetPayload<typeof relatedProductSelect>;

export class ProductIntelligenceRepository {
  constructor(readonly prisma: PrismaClient) {}

  /**
   * READ COMMITTED, so that a row locked by the version claim is re-read as it is now and not as it was when the
   * transaction started. Without it, a shared change could miss an approval that was committed a moment earlier.
   */
  async transaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback, { isolationLevel: 'ReadCommitted', timeout: 20_000 });
  }

  // ---- products ----

  async findProduct(id: string, db: IntelligenceDb = this.prisma): Promise<ProductRecord | null> {
    return db.product.findUnique({ where: { id }, select: productSelect });
  }

  async findProducts(ids: string[], db: IntelligenceDb = this.prisma): Promise<ProductRecord[]> {
    return ids.length === 0 ? [] : db.product.findMany({ where: { id: { in: ids } }, select: productSelect });
  }

  /** For checking many products at once: a fraction of the data of `findProducts`, and the groups of an ingredient only once. */
  async findForEvaluation(ids: string[], db: IntelligenceDb = this.prisma): Promise<EvaluationRecord[]> {
    if (ids.length === 0) return [];
    const [rows, intelligence] = await Promise.all([
      db.$queryRaw<EvaluationRow[]>(Prisma.sql`
        SELECT p.id, p.status, p.deleted_at AS deletedAt,
          (SELECT JSON_ARRAYAGG(x.skin_type_id) FROM product_skin_types x JOIN skin_types t ON t.id = x.skin_type_id WHERE x.product_id = p.id AND t.is_active = 1) AS skinTypeIds,
          (SELECT JSON_ARRAYAGG(x.skin_concern_id) FROM product_skin_concerns x JOIN skin_concerns c ON c.id = x.skin_concern_id WHERE x.product_id = p.id AND c.canonical_id IS NULL AND c.is_active = 1) AS concernIds,
          (SELECT JSON_ARRAYAGG(x.beauty_goal_id) FROM product_beauty_goals x JOIN beauty_goals g ON g.id = x.beauty_goal_id WHERE x.product_id = p.id AND g.is_active = 1) AS goalIds,
          (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', x.ingredient_id, 'key', x.is_key, 'at', x.sort_order)) FROM product_ingredients x WHERE x.product_id = p.id) AS ingredients,
          (SELECT JSON_ARRAYAGG(JSON_OBJECT('id', x.ingredient_id, 'presence', x.presence)) FROM product_allergens x WHERE x.product_id = p.id) AS allergens
        FROM products p WHERE p.id IN (${Prisma.join(ids)}) ORDER BY p.id`),
      db.productIntelligence.findMany({ where: { productId: { in: ids } }, include: { routineStep: { select: { id: true, code: true, isActive: true } } } }),
    ]);
    const known = new Map(intelligence.map((row) => [row.productId, row]));
    const products = rows.map((row) => ({
      row,
      intelligenceIngredients: listOf(row.ingredients).sort((a, b) => a.at - b.at || ascending(a.id, b.id)).map(({ id, key }) => ({ ingredientId: id, isKey: Number(key) === 1 })),
    }));
    const ingredientIds = [...new Set(products.flatMap((product) => product.intelligenceIngredients.map((entry) => entry.ingredientId)))];
    const memberships = ingredientIds.length === 0 ? [] : await db.ingredientGroupMember.findMany({
      where: { ingredientId: { in: ingredientIds }, group: { isActive: true } }, select: { ingredientId: true, groupId: true },
    });
    const ingredients = new Map(ingredientIds.map((id): [string, EvaluationRecord['intelligenceIngredients'][number]['ingredient']] => [id, { groups: [] }]));
    for (const { ingredientId, groupId } of memberships) ingredients.get(ingredientId)!.groups.push({ groupId, group: { isActive: true } });
    return products.map(({ row, intelligenceIngredients }) => ({
      id: row.id,
      status: row.status,
      deletedAt: row.deletedAt,
      skinTypes: listOf(row.skinTypeIds).sort(ascending).map((id) => ({ skinType: { id, isActive: true } })),
      skinConcerns: listOf(row.concernIds).sort(ascending).map((id) => ({ skinConcern: { id, isActive: true } })),
      beautyGoals: listOf(row.goalIds).sort(ascending).map((id) => ({ beautyGoal: { id, isActive: true } })),
      intelligence: known.get(row.id) ?? null,
      intelligenceIngredients: intelligenceIngredients.map((entry) => ({ ...entry, ingredient: ingredients.get(entry.ingredientId)! })),
      allergens: listOf(row.allergens).sort((a, b) => ascending(a.id, b.id)).map(({ id, presence }) => ({ ingredientId: id, presence })),
    }));
  }

  /** Claims the edited version. False when someone else changed the product first. */
  async claimVersion(
    productId: string,
    expectedVersion: number,
    data: Prisma.ProductIntelligenceUncheckedUpdateManyInput,
    db: IntelligenceDb,
  ): Promise<boolean> {
    if (expectedVersion === 0) {
      try {
        await db.productIntelligence.create({
          data: { ...(data as Prisma.ProductIntelligenceUncheckedCreateInput), productId, version: 1, safetyVersion: 1 },
          select: { productId: true },
        });
        return true;
      } catch (error) {
        if (isPrismaCode(error, 'P2002')) return false;
        throw error;
      }
    }
    const { count } = await db.productIntelligence.updateMany({ where: { productId, version: expectedVersion }, data });
    return count === 1;
  }

  async replaceLists(productId: string, state: IntelligenceState, fields: ReadonlySet<IntelligenceField>, db: IntelligenceDb) {
    if (fields.has('skinTypeIds')) {
      await db.productSkinType.deleteMany({ where: { productId } });
      await db.productSkinType.createMany({ data: state.skinTypeIds.map((skinTypeId) => ({ productId, skinTypeId })) });
    }
    if (fields.has('skinConcernIds')) {
      await db.productSkinConcern.deleteMany({ where: replacedConcernsWhere(productId, state.skinConcernIds) });
      await db.productSkinConcern.createMany({
        data: state.skinConcernIds.map((skinConcernId) => ({ productId, skinConcernId })),
      });
    }
    if (fields.has('beautyGoalIds')) {
      await db.productBeautyGoal.deleteMany({ where: { productId } });
      await db.productBeautyGoal.createMany({ data: state.beautyGoalIds.map((beautyGoalId) => ({ productId, beautyGoalId })) });
    }
    if (fields.has('ingredients')) {
      await db.productIngredient.deleteMany({ where: { productId } });
      await db.productIngredient.createMany({
        data: state.ingredients.map(({ ingredientId, isKey }, sortOrder) => ({ productId, ingredientId, isKey, sortOrder })),
      });
    }
    if (fields.has('allergens')) {
      await db.productAllergen.deleteMany({ where: { productId } });
      await db.productAllergen.createMany({ data: state.allergens.map((a) => ({ productId, ...a })) });
    }
  }

  async addEvent(data: Omit<Prisma.ProductIntelligenceEventUncheckedCreateInput, 'id'>, db: IntelligenceDb): Promise<void> {
    await db.productIntelligenceEvent.create({ data: { id: generateUuidV7(), ...data }, select: { id: true } });
  }

  async listEvents(productId: string, page: { skip: number; take: number }) {
    const where = { productId };
    const [items, total] = await Promise.all([
      this.prisma.productIntelligenceEvent.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...page,
        include: { actor: actorSelect },
      }),
      this.prisma.productIntelligenceEvent.count({ where }),
    ]);
    return { items, total };
  }

  // ---- shared changes ----

  /**
   * Re-opens the review of every product a shared change (ingredient, group, rule, skin type) can affect. The first
   * statement locks the rows, so an approval that is being saved at the same moment either sees the new version and
   * is refused, or was committed before and is withdrawn here.
   */
  async invalidateProducts(
    where: Prisma.ProductWhereInput,
    change: { reason: string; actorId: string },
    db: IntelligenceDb,
  ): Promise<{ affected: number; approvalsWithdrawn: number }> {
    const rows = await db.productIntelligence.findMany({ where: { product: { is: where } }, select: { productId: true } });
    return this.invalidateProductIds(rows.map((row) => row.productId), change, db);
  }

  /** `actorId` is null when the change came from the ERP. */
  async invalidateProductIds(
    ids: string[],
    change: { reason: string; actorId: string | null },
    db: IntelligenceDb,
  ): Promise<{ affected: number; approvalsWithdrawn: number }> {
    if (ids.length === 0) return { affected: 0, approvalsWithdrawn: 0 };

    // MySQL needs many seconds for one statement with thousands of parameters, so the products are taken in groups.
    // Every row is locked, always in the same order, before any approval is read.
    const groups = inGroups([...ids].sort());
    for (const group of groups) {
      await db.productIntelligence.updateMany({
        where: { productId: { in: group } },
        data: { version: { increment: 1 }, safetyVersion: { increment: 1 } },
      });
    }
    const approved: Array<{ productId: string; version: number }> = [];
    for (const group of groups) {
      approved.push(...(await db.productIntelligence.findMany({
        where: { productId: { in: group }, reviewStatus: 'APPROVED' },
        select: { productId: true, version: true },
      })));
    }
    for (const group of inGroups(approved.map((row) => row.productId))) {
      await db.productIntelligence.updateMany({
        where: { productId: { in: group } },
        // The note tells the next reviewer why the product is back in their list.
        data: { reviewStatus: 'PENDING_REVIEW', reviewNote: change.reason, approvalWithdrawnBy: change.actorId === null ? 'ERP_IDENTITY' : 'SHARED_DATA' },
      });
    }
    if (approved.length > 0) {
      await db.productIntelligenceEvent.createMany({
        data: approved.map(({ productId, version }) => ({
          id: generateUuidV7(),
          productId,
          type: 'INVALIDATED' as const,
          version,
          fromStatus: 'APPROVED' as const,
          toStatus: 'PENDING_REVIEW' as const,
          note: change.reason,
          actorId: change.actorId,
        })),
      });
    }
    return { affected: ids.length, approvalsWithdrawn: approved.length };
  }

  /** Refreshes the stored completeness (used for list filters) after something outside the row changed. */
  async refreshCompleteness(productId: string, state: IntelligenceState, db: IntelligenceDb): Promise<void> {
    await db.productIntelligence.updateMany({ where: { productId }, data: completenessColumns(state) });
  }

  // ---- references ----

  async findSkinTypes(ids: string[], db: IntelligenceDb = this.prisma) {
    return db.skinType.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true } });
  }

  async findConcerns(ids: string[], db: IntelligenceDb = this.prisma) {
    return db.skinConcern.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true, canonicalId: true } });
  }

  async findGoals(ids: string[], db: IntelligenceDb = this.prisma) {
    return db.beautyGoal.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true } });
  }

  async findIngredients(ids: string[], db: IntelligenceDb = this.prisma) {
    if (ids.length === 0) return [];
    return db.ingredient.findMany({ where: { id: { in: ids } }, select: { id: true, isActive: true, isAllergen: true } });
  }

  async findStep(id: string, db: IntelligenceDb = this.prisma) {
    return db.routineStepDefinition.findUnique({ where: { id }, select: { id: true, isActive: true } });
  }

  async findTemplate(id: string) {
    return this.prisma.intelligenceTemplate.findUnique({ where: { id } });
  }

  // ---- rules ----

  /** Only approved, active rules (with active groups) ever take part in a decision. */
  async activeRules(db: IntelligenceDb = this.prisma): Promise<ActiveRule[]> {
    const rows = await db.compatibilityRule.findMany({
      where: {
        status: 'APPROVED',
        isActive: true,
        AND: [
          { OR: [{ leftGroupId: null }, { leftGroup: { is: { isActive: true } } }] },
          { OR: [{ rightGroupId: null }, { rightGroup: { is: { isActive: true } } }] },
        ],
      },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      scope: row.scope,
      effect: row.effect,
      left: toSubject(row.leftIngredientId, row.leftGroupId)!,
      right: toSubject(row.rightIngredientId, row.rightGroupId),
      skinTypeId: row.skinTypeId,
      reasonAr: row.reasonAr,
      reasonEn: row.reasonEn,
    }));
  }

  /** The names behind rule ids, for display. */
  async describeRules(ids: string[]) {
    if (ids.length === 0) return [];
    const named = { select: { id: true, nameAr: true, nameEn: true } } as const;
    const rows = await this.prisma.compatibilityRule.findMany({
      where: { id: { in: ids } },
      orderBy: { id: 'asc' },
      include: {
        leftIngredient: named,
        leftGroup: named,
        rightIngredient: named,
        rightGroup: named,
        skinType: { select: { id: true, name: true, nameAr: true, nameEn: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      scope: row.scope,
      effect: row.effect,
      left: row.leftIngredient ?? row.leftGroup,
      right: row.rightIngredient ?? row.rightGroup,
      skinType: row.skinType ? { id: row.skinType.id, nameAr: row.skinType.nameAr, nameEn: row.skinType.nameEn ?? row.skinType.name } : null,
      reasonAr: row.reasonAr,
      reasonEn: row.reasonEn,
    }));
  }

  // ---- relations ----

  async listRelations(productId: string, db: IntelligenceDb = this.prisma) {
    return db.productRelation.findMany({
      where: { OR: [{ productId }, { relatedProductId: productId, type: 'SIMILAR' }] },
      orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      include: { product: relatedProductSelect, relatedProduct: relatedProductSelect },
    });
  }

  async findRelatedProducts(ids: string[], db: IntelligenceDb = this.prisma): Promise<RelatedProductRecord[]> {
    return ids.length === 0 ? [] : db.product.findMany({ where: { id: { in: ids } }, ...relatedProductSelect });
  }
}

/**
 * Removes the canonical concerns being replaced. A merged (alias) tag is kept while its canonical option stays on the
 * product, so a merge can still be undone; it goes when the admin removes the canonical option.
 */
export function replacedConcernsWhere(productId: string, keptIds: string[]): Prisma.ProductSkinConcernWhereInput {
  return {
    productId,
    skinConcern: { is: { OR: [{ canonicalId: null }, { canonicalId: { notIn: keptIds } }] } },
  };
}

export function toSubject(ingredientId: string | null, groupId: string | null) {
  if (ingredientId) return { type: 'INGREDIENT' as const, id: ingredientId };
  return groupId ? { type: 'GROUP' as const, id: groupId } : null;
}

export function completenessColumns(state: IntelligenceState) {
  const { routine, recommendation, missing } = computeCompleteness(state);
  return {
    routineCompleteness: routine.percent,
    recommendationCompleteness: recommendation.percent ?? 0,
    missingFields: encodeMissing(missing),
  };
}

export function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === code;
}

/** Turns the admin list filters into a product filter. Mirrors the eligibility rules; the QA tests compare the two. */
export function intelligenceListWhere(filters: IntelligenceListFilters): Prisma.ProductWhereInput[] {
  const none: Prisma.ProductWhereInput = { intelligence: { is: null } };
  const has = (where: Prisma.ProductIntelligenceWhereInput): Prisma.ProductWhereInput => ({ intelligence: { is: where } });
  const inactiveProduct: Prisma.ProductWhereInput[] = [{ status: { not: 'ACTIVE' } }, { deletedAt: { not: null } }];
  const conditions: Prisma.ProductWhereInput[] = [];

  if (filters.careClass) {
    const match = has({ careClass: filters.careClass });
    conditions.push(filters.careClass === 'UNCLASSIFIED' ? { OR: [none, match] } : match);
  }
  if (filters.reviewStatus) {
    const match = has({ reviewStatus: filters.reviewStatus });
    conditions.push(filters.reviewStatus === 'DRAFT' ? { OR: [none, match] } : match);
  }
  if (filters.completeness === 'NOT_STARTED') conditions.push(none);
  if (filters.completeness === 'INCOMPLETE') conditions.push(has({ missingFields: { not: '' } }));
  if (filters.completeness === 'COMPLETE') conditions.push(has({ missingFields: '' }));
  if (filters.missingField) {
    // A product nobody has worked on misses everything except the tags it already carries.
    const untouched: Prisma.ProductWhereInput =
      filters.missingField === 'SKIN_TYPES'
        ? { ...none, skinTypes: { none: {} } }
        : filters.missingField === 'CONCERNS_OR_GOALS'
          ? { ...none, skinConcerns: { none: {} }, beautyGoals: { none: {} } }
          : none;
    conditions.push({ OR: [untouched, has({ missingFields: { contains: `,${filters.missingField},` } })] });
  }
  if (filters.skinTypeId) conditions.push({ skinTypes: { some: { skinTypeId: filters.skinTypeId } } });
  if (filters.routineStepId) conditions.push(has({ routineStepId: filters.routineStepId }));
  if (filters.withdrawnBy) conditions.push(has({ approvalWithdrawnBy: filters.withdrawnBy === 'ANY' ? { not: null } : filters.withdrawnBy }));
  if (filters.excludedBecause) {
    const notApproved = { not: 'APPROVED' } as const;
    const because: Record<NonNullable<typeof filters.excludedBecause>, Prisma.ProductWhereInput> = {
      PRODUCT_INACTIVE: { OR: inactiveProduct },
      NOT_CLASSIFIED: { OR: [none, has({ careClass: 'UNCLASSIFIED' })] },
      NOT_FACE_SKINCARE: has({ careClass: { notIn: ['UNCLASSIFIED', 'FACE_SKINCARE'] } }),
      ROUTINE_DISABLED: { OR: [none, has({ routineEnabled: false })] },
      METADATA_INCOMPLETE: has({ careClass: 'FACE_SKINCARE', missingFields: { not: '' } }),
      STEP_INACTIVE: has({ routineStep: { is: { isActive: false } } }),
      NOT_APPROVED: { OR: [none, has({ reviewStatus: notApproved })] },
      NOT_APPROVED_SKINCARE: has({ careClass: { in: ['FACE_SKINCARE', 'BODY_CARE'] }, reviewStatus: notApproved }),
      RECOMMENDATION_DISABLED: has({ recommendationEnabled: false }),
    };
    conditions.push(because[filters.excludedBecause]);
  }
  if (filters.routineEligibility) {
    // An approval needs complete, valid data and at least one skin type no rule blocks, and is withdrawn when any of
    // that changes, so APPROVED already covers those reasons.
    const eligible: Prisma.ProductWhereInput = {
      status: 'ACTIVE',
      deletedAt: null,
      ...has({
        careClass: 'FACE_SKINCARE',
        routineEnabled: true,
        reviewStatus: 'APPROVED',
        missingFields: '',
        routineStep: { is: { isActive: true } },
      }),
    };
    // Spelled out instead of NOT(...): SQL would drop products without a row, because NOT(NULL) is not true.
    const notEligible: Prisma.ProductWhereInput = {
      OR: [
        ...inactiveProduct,
        none,
        has({
          OR: [
            { careClass: { not: 'FACE_SKINCARE' } },
            { routineEnabled: false },
            { reviewStatus: { not: 'APPROVED' } },
            { missingFields: { not: '' } },
            { routineStepId: null },
            { routineStep: { is: { isActive: false } } },
          ],
        }),
      ],
    };
    conditions.push(filters.routineEligibility === 'ELIGIBLE' ? eligible : notEligible);
  }
  if (filters.recommendationEligibility) {
    const eligible: Prisma.ProductWhereInput = {
      status: 'ACTIVE',
      deletedAt: null,
      OR: [none, has({ recommendationEnabled: true })],
    };
    const notEligible: Prisma.ProductWhereInput = { OR: [...inactiveProduct, has({ recommendationEnabled: false })] };
    conditions.push(filters.recommendationEligibility === 'ELIGIBLE' ? eligible : notEligible);
  }
  return conditions;
}

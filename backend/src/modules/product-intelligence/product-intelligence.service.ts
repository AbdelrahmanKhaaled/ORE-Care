import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { IntelligenceEventType, IntelligenceReviewStatus } from '../../generated/prisma/enums.js';
import { toPagination, toSkipTake } from '../admin/admin.utils.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import {
  completenessColumns,
  isPrismaCode,
  type IntelligenceDb,
  type EvaluationRecord,
  type ProductIntelligenceRepository,
  type ProductRecord,
  type RelatedProductRecord,
} from './product-intelligence.repository.js';
import {
  applyPatch,
  blockedSkinTypes,
  changedFields,
  computeCompleteness,
  concernsProduct,
  EMPTY_STATE,
  findContradictions,
  isEmptyValue,
  isSafetyChange,
  PRODUCT_FACT_FIELDS,
  resolvePair,
  routineReasons,
  TEMPLATE_FIELDS,
  type FieldProblem,
} from './product-intelligence.rules.js';
import type {
  ActiveRule,
  Completeness,
  Eligibility,
  IntelligenceField,
  IntelligencePatch,
  IntelligenceState,
  PairCompatibility,
  ProductComposition,
  RecommendationIneligibilityReason,
  RoutineEligibility,
  RoutineIntelligence,
} from './product-intelligence.types.js';
import type {
  BulkApplyInput,
  BulkOperation,
  BulkPreviewInput,
  ChangeSource,
  HistoryQuery,
  ReplaceRelationsInput,
  RequestRevisionInput,
  ReviewInput,
  UpdateIntelligenceInput,
} from './product-intelligence.validation.js';

const MODULE = 'PRODUCT_INTELLIGENCE';
const LIST_FIELDS: ReadonlySet<IntelligenceField> = new Set([
  'skinTypeIds',
  'skinConcernIds',
  'beautyGoalIds',
  'ingredients',
  'allergens',
]);

interface ReviewView {
  status: IntelligenceReviewStatus;
  version: number;
  approvalCurrent: boolean;
}

export class ProductIntelligenceService {
  constructor(
    private readonly repository: ProductIntelligenceRepository,
    private readonly auditService: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  async getProduct(id: string) {
    const [record, rules, relations] = await Promise.all([
      this.requireProduct(id),
      this.repository.activeRules(),
      this.repository.listRelations(id),
    ]);
    const state = toState(record);
    const review = toReview(record);
    const completeness = computeCompleteness(state);
    const row = record.intelligence;
    const self = compositionOf(record.intelligenceIngredients);
    const applicableRules = await this.repository.describeRules(
      rules.filter((rule) => concernsProduct(self, rule)).map((rule) => rule.id),
    );

    const relationView = (type: 'SIMILAR' | 'COMPLEMENTARY') =>
      relations
        .filter((relation) => relation.type === type)
        .map((relation) => {
          const other = relation.productId === id ? relation.relatedProduct : relation.product;
          return {
            product: toProductRef(other),
            priority: relation.priority,
            isActive: relation.isActive,
            compatibility: this.compatibilityOf(self, other, rules),
          };
        });

    return {
      product: {
        ...toProductRef(record),
        /** Free text kept from the catalogue screen, shown as reference while the structured fields are filled in. */
        legacyIngredients: record.ingredients,
        legacyHowToUse: record.howToUse,
      },
      intelligence: state,
      labels: {
        routineStep: row?.routineStep ? toStepRef(row.routineStep) : null,
        skinTypes: record.skinTypes.map((t) => toOption(t.skinType)),
        skinConcerns: record.skinConcerns.map((c) => toOption(c.skinConcern)),
        beautyGoals: record.beautyGoals.map((g) => toOption(g.beautyGoal)),
        ingredients: record.intelligenceIngredients.map(({ ingredient: { groups: _groups, ...ingredient } }) => ingredient),
        allergens: record.allergens.map(({ ingredient }) => ingredient),
      },
      /** What is known about the ingredients: nothing, entered but unreviewed, or covered by a current approval. */
      ingredientsReview:
        state.ingredientsDeclaration === 'NOT_PROVIDED'
          ? ('NOT_PROVIDED' as const)
          : review.status === 'APPROVED' && review.approvalCurrent
            ? ('REVIEWED_APPROVED' as const)
            : ('PROVIDED_NOT_REVIEWED' as const),
      completeness: { routine: completeness.routine, recommendation: completeness.recommendation },
      eligibility: {
        routine: this.routineEligibility(record, rules),
        recommendation: recommendationEligibility(record, state),
      },
      review: {
        ...review,
        safetyVersion: row?.safetyVersion ?? 0,
        approvedVersion: row?.approvedVersion ?? null,
        note: row?.reviewNote ?? null,
        reviewedAt: row?.reviewedAt ?? null,
        reviewedBy: row?.reviewedBy ?? null,
        createdAt: row?.createdAt ?? null,
        createdBy: row?.createdBy ?? null,
        updatedAt: row?.updatedAt ?? null,
        updatedBy: row?.updatedBy ?? null,
      },
      /** Approved rules that mention something this product contains. */
      applicableRules,
      relations: { similar: relationView('SIMILAR'), complementary: relationView('COMPLEMENTARY') },
    };
  }

  /** Compact status per product for the product list. Unknown ids are left out. */
  async getSummaries(ids: string[]) {
    const [records, rules] = await Promise.all([this.repository.findProducts(ids), this.repository.activeRules()]);
    const byId = new Map(records.map((record) => [record.id, record]));
    return ids.flatMap((id) => {
      const record = byId.get(id);
      if (!record) return [];
      const state = toState(record);
      const completeness = computeCompleteness(state);
      const { status, version } = toReview(record);
      return [
        {
          productId: id,
          careClass: state.careClass,
          reviewStatus: status,
          /** Why an earlier approval no longer holds; null when there is nothing to check again. */
          approvalWithdrawnBy: record.intelligence?.approvalWithdrawnBy ?? null,
          reviewNote: record.intelligence?.reviewNote ?? null,
          version,
          routineCompleteness: completeness.routine.percent,
          recommendationCompleteness: completeness.recommendation.percent,
          missingFields: completeness.missing,
          routineEligibility: this.routineEligibility(record, rules),
          recommendationEligibility: recommendationEligibility(record, state),
        },
      ];
    });
  }

  async getHistory(id: string, query: HistoryQuery) {
    await this.requireProduct(id);
    const { items, total } = await this.repository.listEvents(id, toSkipTake(query));
    return {
      items: items.map((event) => ({
        id: event.id,
        type: event.type,
        version: event.version,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        changedFields: event.changedFields ?? [],
        note: event.note,
        snapshot: event.snapshot,
        actor: event.actor,
        createdAt: event.createdAt,
      })),
      pagination: toPagination(query, total),
    };
  }

  // ---------------------------------------------------------------------------
  // Eligibility (for the future routine engine; not exposed to customers)
  // ---------------------------------------------------------------------------

  /** Evaluates products in the order given. An unknown id is reported, not skipped. */
  async evaluateRoutineEligibility(productIds: string[]): Promise<RoutineEligibility[]> {
    const [records, rules] = await Promise.all([this.repository.findProducts(productIds), this.repository.activeRules()]);
    const byId = new Map(records.map((record) => [record.id, record]));
    return productIds.map((productId) => {
      const record = byId.get(productId);
      return record
        ? this.routineEligibility(record, rules)
        : { productId, eligible: false, reasons: ['PRODUCT_NOT_FOUND'], blockedSkinTypeIds: [] };
    });
  }

  /**
   * The same decision as `evaluateRoutineEligibility`, with the data and the approved rules it was made from, read in one
   * go so that routine generation never mixes two moments.
   */
  async loadRoutineIntelligence(productIds: string[], db?: IntelligenceDb): Promise<{ products: Map<string, RoutineIntelligence>; rules: ActiveRule[] }> {
    const [records, rules] = await Promise.all([this.repository.findForEvaluation([...new Set(productIds)], db), this.repository.activeRules(db)]);
    const products = new Map(
      records.map((record): [string, RoutineIntelligence] => {
        const step = record.intelligence?.routineStep;
        const state = toState(record);
        return [
          record.id,
          {
            ...this.routineEligibility(record, rules, state),
            state,
            step: step ? { id: step.id, code: step.code } : null,
            version: record.intelligence?.version ?? 0,
            safetyVersion: record.intelligence?.safetyVersion ?? 0,
            composition: compositionOf(record.intelligenceIngredients),
          },
        ];
      }),
    );
    return { products, rules };
  }

  private routineEligibility(record: EvaluationRecord, rules: ActiveRule[], state = toState(record)): RoutineEligibility {
    const review = toReview(record);
    const blockedSkinTypeIds = blockedSkinTypes(compositionOf(record.intelligenceIngredients), rules);
    const reasons = routineReasons({
      productActive: isActiveProduct(record),
      state,
      completeness: computeCompleteness(state),
      stepActive: record.intelligence?.routineStep?.isActive ?? false,
      approved: review.status === 'APPROVED',
      approvalCurrent: review.approvalCurrent,
      blockedSkinTypeIds,
    });
    return { productId: record.id, eligible: reasons.length === 0, reasons, blockedSkinTypeIds };
  }

  private compatibilityOf(
    self: ProductComposition,
    other: RelatedProductRecord,
    rules: ActiveRule[],
  ): PairCompatibility & { reasons: Array<{ ruleId: string; effect: string; scope: string; reasonAr: string | null; reasonEn: string }> } {
    const pair = resolvePair(self, compositionOf(other.intelligenceIngredients), rules);
    return {
      ...pair,
      reasons: rules
        .filter((rule) => pair.ruleIds.includes(rule.id))
        .map(({ id, effect, scope, reasonAr, reasonEn }) => ({ ruleId: id, effect, scope, reasonAr, reasonEn })),
    };
  }

  // ---------------------------------------------------------------------------
  // Editing
  // ---------------------------------------------------------------------------

  async update(id: string, input: UpdateIntelligenceInput, audit: AuditActorContext) {
    await this.change(id, input.expectedVersion, () => input.changes as IntelligencePatch, 'INTELLIGENCE_UPDATED', audit);
    return this.getProduct(id);
  }

  /**
   * Applies one edit in its own transaction. ERP data is never written: only the intelligence tables and the
   * skin type / concern / goal tags are touched, so `products.updated_at` stays what the ERP sync made it.
   */
  private async change(
    id: string,
    expectedVersion: number,
    build: (state: IntelligenceState) => IntelligencePatch,
    action: string,
    audit: AuditActorContext,
  ): Promise<{ changed: IntelligenceField[]; version: number }> {
    const outcome = await this.repository.transaction(async (tx) => {
      const record = await this.requireEditableProduct(id, tx);
      const review = toReview(record);
      if (review.version !== expectedVersion) throw staleVersion(review.version);

      const before = toState(record);
      const plan = await this.plan(before, build(before), tx);
      if (plan.problems.length > 0) throw invalid(plan.problems);
      if (plan.changed.length === 0) return { changed: plan.changed, version: review.version, before, after: before };

      const { after, changed } = plan;
      const version = expectedVersion + 1;
      const status = statusAfterEdit(review.status, plan.safetyChange);
      const claimed = await this.repository.claimVersion(
        id,
        expectedVersion,
        {
          ...scalarColumns(after),
          ...completenessColumns(after),
          reviewStatus: status,
          ...(review.status === 'APPROVED' && status !== 'APPROVED' && { approvalWithdrawnBy: 'PRODUCT_EDIT' }),
          updatedById: audit.adminId,
          ...(expectedVersion === 0
            ? { createdById: audit.adminId }
            : { version: { increment: 1 }, ...(plan.safetyChange && { safetyVersion: { increment: 1 } }) }),
        },
        tx,
      );
      if (!claimed) throw staleVersion();
      await this.repository.replaceLists(id, after, new Set(changed), tx);
      await this.repository.addEvent(
        {
          productId: id,
          type: review.status === 'APPROVED' && status !== 'APPROVED' ? 'INVALIDATED' : 'UPDATED',
          version,
          fromStatus: review.status,
          toStatus: status,
          changedFields: changed,
          actorId: audit.adminId,
        },
        tx,
      );
      return { changed, version, before, after };
    });

    if (outcome.changed.length > 0) {
      await this.audit(audit, action, id, pick(outcome.before, outcome.changed), pick(outcome.after, outcome.changed));
    }
    return { changed: outcome.changed, version: outcome.version };
  }

  /** Works out what a patch would do, including reference checks, without writing anything. */
  private async plan(before: IntelligenceState, patch: IntelligencePatch, db?: IntelligenceDb) {
    const problems: FieldProblem[] = [];
    const resolved = { ...patch };
    const added = (field: 'skinTypeIds' | 'skinConcernIds' | 'beautyGoalIds') =>
      (patch[field] ?? []).filter((id) => !before[field].includes(id));

    const checkActive = (field: IntelligenceField, label: string, ids: string[], rows: Array<{ id: string; isActive: boolean }>) => {
      const active = new Set(rows.filter((row) => row.isActive).map((row) => row.id));
      if (ids.some((id) => !active.has(id))) problems.push({ path: field, message: `A selected ${label} does not exist or is inactive` });
    };

    const newTypes = added('skinTypeIds');
    if (newTypes.length > 0) checkActive('skinTypeIds', 'skin type', newTypes, await this.repository.findSkinTypes(newTypes, db));
    const newGoals = added('beautyGoalIds');
    if (newGoals.length > 0) checkActive('beautyGoalIds', 'goal', newGoals, await this.repository.findGoals(newGoals, db));
    const newConcerns = added('skinConcernIds');
    if (newConcerns.length > 0) {
      const rows = await this.repository.findConcerns(newConcerns, db);
      checkActive('skinConcernIds', 'concern', newConcerns, rows);
      // Ids of merged concerns are still accepted, and stored as the option they were merged into.
      const canonical = new Map(rows.map((row) => [row.id, row.canonicalId ?? row.id]));
      resolved.skinConcernIds = [...new Set((patch.skinConcernIds ?? []).map((id) => canonical.get(id) ?? id))];
    }
    if (patch.routineStepId && patch.routineStepId !== before.routineStepId) {
      const step = await this.repository.findStep(patch.routineStepId, db);
      if (!step?.isActive) problems.push({ path: 'routineStepId', message: 'The selected routine step does not exist or is inactive' });
    }

    const after = applyPatch(before, resolved);
    const ingredientIds = [...new Set([...after.ingredients, ...after.allergens].map((i) => i.ingredientId))];
    const ingredients = await this.repository.findIngredients(ingredientIds, db);
    for (const field of ['ingredients', 'allergens'] as const) {
      const known = new Set(before[field].map((i) => i.ingredientId));
      const fresh = after[field].map((i) => i.ingredientId).filter((id) => !known.has(id));
      checkActive(field, field === 'ingredients' ? 'ingredient' : 'allergen', fresh, ingredients);
    }
    problems.push(...findContradictions(after, new Set(ingredients.filter((i) => i.isAllergen).map((i) => i.id))));
    return { after, problems, changed: changedFields(before, after), safetyChange: isSafetyChange(before, after) };
  }

  // ---------------------------------------------------------------------------
  // Review workflow
  // ---------------------------------------------------------------------------

  async submit(id: string, input: ReviewInput, audit: AuditActorContext) {
    return this.transition(id, input.expectedVersion, input.note ?? null, 'SUBMITTED', audit);
  }

  async approve(id: string, input: ReviewInput, audit: AuditActorContext) {
    return this.transition(id, input.expectedVersion, input.note ?? null, 'APPROVED', audit);
  }

  async requestRevision(id: string, input: RequestRevisionInput, audit: AuditActorContext) {
    return this.transition(id, input.expectedVersion, input.note, 'REVISION_REQUESTED', audit);
  }

  private async transition(
    id: string,
    expectedVersion: number,
    note: string | null,
    type: Extract<IntelligenceEventType, 'SUBMITTED' | 'APPROVED' | 'REVISION_REQUESTED'>,
    audit: AuditActorContext,
  ) {
    const { from, to } = TRANSITIONS[type];
    const previous = await this.repository.transaction(async (tx) => {
      const record = await this.requireEditableProduct(id, tx);
      const review = toReview(record);
      if (review.version !== expectedVersion) throw staleVersion(review.version);
      if (!from.includes(review.status) || review.version === 0) {
        throw AppError.conflict(`This is not possible while the product is ${review.status}`, { status: review.status });
      }

      const state = toState(record);
      if (type !== 'REVISION_REQUESTED') {
        const { missing } = computeCompleteness(state);
        if (missing.length > 0) throw AppError.unprocessableEntity('Required information is missing', { missingFields: missing });
      }
      if (type === 'APPROVED') await this.assertApprovable(record, state, tx);

      const version = expectedVersion + 1;
      const now = new Date();
      const claimed = await this.repository.claimVersion(
        id,
        expectedVersion,
        {
          reviewStatus: to,
          reviewNote: note,
          version: { increment: 1 },
          ...(type !== 'SUBMITTED' && { reviewedById: audit.adminId, reviewedAt: now }),
          ...(type === 'APPROVED' && {
            approvedVersion: version,
            approvedSafetyVersion: record.intelligence?.safetyVersion ?? null,
            approvalWithdrawnBy: null,
          }),
        },
        tx,
      );
      if (!claimed) throw staleVersion();
      await this.repository.addEvent(
        {
          productId: id,
          type,
          version,
          fromStatus: review.status,
          toStatus: to,
          note,
          actorId: audit.adminId,
          ...(type === 'APPROVED' && { snapshot: state as unknown as Prisma.InputJsonValue }),
        },
        tx,
      );
      return review.status;
    });
    await this.audit(audit, `INTELLIGENCE_${type}`, id, { reviewStatus: previous }, { reviewStatus: to, note });
    return this.getProduct(id);
  }

  /** The shared data may have changed since the product was edited, so everything is checked again on approval. */
  private async assertApprovable(record: ProductRecord, state: IntelligenceState, tx: Prisma.TransactionClient) {
    const allergens = new Set(record.intelligenceIngredients.filter((i) => i.ingredient.isAllergen).map((i) => i.ingredientId));
    const problems = findContradictions(state, allergens);
    if (!record.intelligence?.routineStep?.isActive && state.careClass === 'FACE_SKINCARE') {
      problems.push({ path: 'routineStepId', message: 'The routine step is inactive' });
    }
    if (record.intelligenceIngredients.some((i) => !i.ingredient.isActive)) {
      problems.push({ path: 'ingredients', message: 'The ingredient list contains an inactive ingredient' });
    }
    const blocked = blockedSkinTypes(compositionOf(record.intelligenceIngredients), await this.repository.activeRules(tx));
    if (state.skinTypeIds.length > 0 && state.skinTypeIds.every((skinTypeId) => blocked.includes(skinTypeId))) {
      problems.push({ path: 'skinTypeIds', message: 'Approved rules block this product for every selected skin type' });
    }
    if (problems.length > 0) throw invalid(problems);
  }

  // ---------------------------------------------------------------------------
  // Relations
  // ---------------------------------------------------------------------------

  async replaceRelations(id: string, input: ReplaceRelationsInput, audit: AuditActorContext) {
    const summary = await this.repository.transaction(async (tx) => {
      const record = await this.requireEditableProduct(id, tx);
      const review = toReview(record);
      if (review.version !== input.expectedVersion) throw staleVersion(review.version);

      const existing = await this.repository.listRelations(id, tx);
      const wanted = [
        ...input.similar.map((r) => ({ ...r, type: 'SIMILAR' as const })),
        ...input.complementary.map((r) => ({ ...r, type: 'COMPLEMENTARY' as const })),
      ];
      await this.assertRelations(id, record, wanted, tx);

      const key = (type: string, otherId: string) => relationKey(type, id, otherId);
      const wantedKeys = new Set(wanted.map((r) => key(r.type, r.productId)));
      const byKey = new Map(existing.map((r) => [r.pairKey, r]));
      const removed = existing.filter((r) => !wantedKeys.has(r.pairKey));
      const created = wanted.filter((r) => !byKey.has(key(r.type, r.productId)));
      const updated = wanted.filter((r) => {
        const row = byKey.get(key(r.type, r.productId));
        return row && (row.priority !== r.priority || row.isActive !== r.isActive);
      });
      if (removed.length + created.length + updated.length === 0) return null;

      const claimed = await this.repository.claimVersion(
        id,
        input.expectedVersion,
        input.expectedVersion === 0
          ? { ...completenessColumns(toState(record)), createdById: audit.adminId, updatedById: audit.adminId }
          : { version: { increment: 1 }, updatedById: audit.adminId },
        tx,
      );
      if (!claimed) throw staleVersion();

      try {
        await tx.productRelation.deleteMany({ where: { id: { in: removed.map((r) => r.id) } } });
        await tx.productRelation.createMany({
          data: created.map(({ productId: relatedProductId, type, priority, isActive }) => ({
            id: generateUuidV7(),
            productId: id,
            relatedProductId,
            type,
            priority,
            isActive,
            pairKey: key(type, relatedProductId),
          })),
        });
      } catch (error) {
        if (isPrismaCode(error, 'P2002')) throw staleVersion();
        throw error;
      }
      for (const relation of updated) {
        await tx.productRelation.update({
          where: { pairKey: key(relation.type, relation.productId) },
          data: { priority: relation.priority, isActive: relation.isActive },
          select: { id: true },
        });
      }

      // A similar product shows the same pair on its own screen, so an editor open there must not overwrite it.
      const mirrored = new Set([
        ...removed.filter((r) => r.type === 'SIMILAR').map((r) => (r.productId === id ? r.relatedProductId : r.productId)),
        ...[...created, ...updated].filter((r) => r.type === 'SIMILAR').map((r) => r.productId),
      ]);
      await tx.productIntelligence.updateMany({
        where: { productId: { in: [...mirrored] } },
        data: { version: { increment: 1 } },
      });

      await this.repository.addEvent(
        {
          productId: id,
          type: 'UPDATED',
          version: input.expectedVersion + 1,
          fromStatus: review.status,
          toStatus: review.status,
          changedFields: ['relations'],
          actorId: audit.adminId,
        },
        tx,
      );
      const refs = (rows: Array<{ type: string; productId: string; relatedProductId?: string }>) =>
        rows.map((r) => ({ type: r.type, productId: r.relatedProductId === undefined || r.relatedProductId === id ? r.productId : r.relatedProductId }));
      return { removed: refs(removed), created: refs(created), updated: refs(updated) };
    });
    if (summary) await this.audit(audit, 'INTELLIGENCE_RELATIONS_UPDATED', id, { removed: summary.removed }, summary);
    return this.getProduct(id);
  }

  private async assertRelations(
    id: string,
    record: ProductRecord,
    wanted: Array<{ productId: string; type: 'SIMILAR' | 'COMPLEMENTARY' }>,
    tx: Prisma.TransactionClient,
  ) {
    if (wanted.some((r) => r.productId === id)) throw AppError.unprocessableEntity('A product cannot be related to itself');
    const similar = new Set(wanted.filter((r) => r.type === 'SIMILAR').map((r) => r.productId));
    const complementary = wanted.filter((r) => r.type === 'COMPLEMENTARY').map((r) => r.productId);
    const both = complementary.filter((productId) => similar.has(productId));
    if (both.length > 0) {
      throw AppError.unprocessableEntity('A product cannot be both similar and complementary', { productIds: both });
    }

    const ids = wanted.map((r) => r.productId);
    const products = await this.repository.findRelatedProducts(ids, tx);
    const usable = new Map(products.filter((p) => p.deletedAt === null).map((p) => [p.id, p]));
    const missing = ids.filter((productId) => !usable.has(productId));
    if (missing.length > 0) throw AppError.unprocessableEntity('Some related products were not found', { productIds: missing });

    // The other product may already list this one as complementary.
    const reverse = await tx.productRelation.findMany({
      where: { type: 'COMPLEMENTARY', relatedProductId: id, productId: { in: [...similar] } },
      select: { productId: true },
    });
    if (reverse.length > 0) {
      throw AppError.unprocessableEntity('A product cannot be both similar and complementary', {
        productIds: reverse.map((r) => r.productId),
      });
    }

    const rules = await this.repository.activeRules(tx);
    const self = compositionOf(record.intelligenceIngredients);
    const blocked = complementary.filter(
      (productId) => resolvePair(self, compositionOf(usable.get(productId)!.intelligenceIngredients), rules).sameRoutine === 'BLOCK',
    );
    if (blocked.length > 0) {
      throw AppError.unprocessableEntity('An approved rule blocks these products from being used together', { productIds: blocked });
    }
  }

  // ---------------------------------------------------------------------------
  // Bulk editing, templates and copying from another product
  // ---------------------------------------------------------------------------

  async previewBulk({ productIds, source }: BulkPreviewInput) {
    const [build, records] = await Promise.all([this.patchBuilder(source), this.repository.findProducts(productIds)]);
    const byId = new Map(records.map((record) => [record.id, record]));
    const items = [];
    for (const productId of productIds) {
      const record = byId.get(productId);
      if (!record || record.deletedAt) {
        items.push({ productId, name: null, expectedVersion: 0, changes: [], problems: [{ path: 'productId', message: 'Product not found' }], withdrawsApproval: false, missingFields: [] });
        continue;
      }
      const before = toState(record);
      const review = toReview(record);
      const plan = await this.plan(before, build(before));
      items.push({
        productId,
        name: record.name,
        expectedVersion: review.version,
        changes: plan.changed.map((field) => ({ field, before: before[field], after: plan.after[field] })),
        problems: plan.problems,
        withdrawsApproval: plan.changed.length > 0 && review.status !== statusAfterEdit(review.status, plan.safetyChange),
        missingFields: computeCompleteness(plan.after).missing,
      });
    }
    return {
      items,
      summary: {
        selected: items.length,
        willChange: items.filter((i) => i.changes.length > 0 && i.problems.length === 0).length,
        unchanged: items.filter((i) => i.changes.length === 0 && i.problems.length === 0).length,
        withProblems: items.filter((i) => i.problems.length > 0).length,
        approvalsWithdrawn: items.filter((i) => i.withdrawsApproval && i.problems.length === 0).length,
      },
    };
  }

  /** Every product is its own transaction: one that fails is reported and does not undo or stop the others. */
  async applyBulk(input: BulkApplyInput, audit: AuditActorContext) {
    const build = await this.patchBuilder(input.source);
    const results: Array<{ productId: string; status: 'UPDATED' | 'UNCHANGED' | 'FAILED'; changedFields: IntelligenceField[]; error: { code: string; message: string; details?: unknown } | null }> = [];
    for (const { productId, expectedVersion } of input.items) {
      try {
        const { changed } = await this.change(productId, expectedVersion, build, 'INTELLIGENCE_BULK_UPDATED', audit);
        results.push({ productId, status: changed.length > 0 ? 'UPDATED' : 'UNCHANGED', changedFields: changed, error: null });
      } catch (error) {
        if (!(error instanceof AppError)) logger.error(`Bulk intelligence update failed for product ${productId}`, error);
        results.push({
          productId,
          status: 'FAILED',
          changedFields: [],
          error:
            error instanceof AppError
              ? { code: error.code, message: error.message, details: error.details }
              : { code: 'INTERNAL_ERROR', message: 'This product could not be updated' },
        });
      }
    }
    const count = (status: string) => results.filter((r) => r.status === status).length;
    const summary = { selected: results.length, updated: count('UPDATED'), unchanged: count('UNCHANGED'), failed: count('FAILED') };
    await this.audit(audit, 'INTELLIGENCE_BULK_APPLIED', null, null, {
      ...summary,
      source: input.source as unknown as Prisma.InputJsonValue,
    });
    return { results, summary };
  }

  private async patchBuilder(source: ChangeSource): Promise<(state: IntelligenceState) => IntelligencePatch> {
    if (source.type === 'OPERATIONS') return (state) => operationsPatch(source.operations, state);

    let values: IntelligencePatch;
    if (source.type === 'TEMPLATE') {
      const template = await this.repository.findTemplate(source.templateId);
      if (!template?.isActive) throw AppError.notFound('Template not found or inactive');
      values = pick(template.fields as unknown as IntelligenceState, TEMPLATE_FIELDS);
    } else {
      const record = await this.requireProduct(source.productId);
      const state = toState(record);
      const fields: IntelligenceField[] = [...TEMPLATE_FIELDS, ...(source.includeProductFacts ? PRODUCT_FACT_FIELDS : [])];
      // An empty value in the source is "nothing to copy", never a reason to empty the target.
      values = pick(state, fields.filter((field) => !isEmptyValue(field, state)));
    }
    if (source.mode === 'OVERWRITE') return () => values;
    return (state) => {
      const patch = pick(values, (Object.keys(values) as IntelligenceField[]).filter((field) => isEmptyValue(field, state)));
      // The limit belongs to the frequency: it is only filled in together with it.
      if (patch.usageFrequency === undefined) delete patch.maxUsesPerWeek;
      return patch;
    };
  }

  // ---------------------------------------------------------------------------
  // Hooks for changes made elsewhere
  // ---------------------------------------------------------------------------

  /**
   * Called inside the transaction of the existing product screen (PATCH /admin/products/:id), which can also edit the
   * shared tags and the free-text ingredients. Products without intelligence need nothing.
   */
  async onCatalogEnrichment(id: string, changed: { safety: boolean; fields: string[] }, audit: AuditActorContext, tx: Prisma.TransactionClient) {
    if (changed.fields.length === 0) return;
    const record = await this.repository.findProduct(id, tx);
    if (!record?.intelligence) return;
    const review = toReview(record);
    const status = statusAfterEdit(review.status, changed.safety);
    const claimed = await this.repository.claimVersion(
      id,
      review.version,
      {
        ...completenessColumns(toState(record)),
        reviewStatus: status,
        ...(review.status === 'APPROVED' && status !== 'APPROVED' && { approvalWithdrawnBy: 'PRODUCT_EDIT' }),
        updatedById: audit.adminId,
        version: { increment: 1 },
        ...(changed.safety && { safetyVersion: { increment: 1 } }),
      },
      tx,
    );
    if (!claimed) throw staleVersion();
    await this.repository.addEvent(
      {
        productId: id,
        type: review.status === 'APPROVED' && status !== 'APPROVED' ? 'INVALIDATED' : 'UPDATED',
        version: review.version + 1,
        fromStatus: review.status,
        toStatus: status,
        changedFields: changed.fields,
        note: 'Changed on the catalogue details screen',
        actorId: audit.adminId,
      },
      tx,
    );
  }

  /** Recomputes the stored completeness of products after an option they use was switched on or off. */
  async refreshCompleteness(where: Prisma.ProductWhereInput, tx: Prisma.TransactionClient): Promise<void> {
    const rows = await tx.product.findMany({ where: { AND: [where, { intelligence: { isNot: null } }] }, select: { id: true } });
    for (const { id } of rows) {
      const record = await this.repository.findProduct(id, tx);
      if (record) await this.repository.refreshCompleteness(id, toState(record), tx);
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async requireProduct(id: string, db?: IntelligenceDb): Promise<ProductRecord> {
    const record = await this.repository.findProduct(id, db);
    if (!record) throw AppError.notFound('Product not found');
    return record;
  }

  private async requireEditableProduct(id: string, db: IntelligenceDb): Promise<ProductRecord> {
    const record = await this.requireProduct(id, db);
    if (record.deletedAt) throw AppError.notFound('Product not found');
    return record;
  }

  private audit(context: AuditActorContext, action: string, productId: string | null, oldValue: unknown, newValue: unknown) {
    return this.auditService.log({
      ...context,
      action,
      module: MODULE,
      entityType: 'Product',
      entityId: productId,
      oldValue: oldValue as Prisma.InputJsonValue | null,
      newValue: newValue as Prisma.InputJsonValue | null,
    });
  }
}

const TRANSITIONS = {
  SUBMITTED: { from: ['DRAFT', 'NEEDS_REVISION'], to: 'PENDING_REVIEW' },
  APPROVED: { from: ['PENDING_REVIEW'], to: 'APPROVED' },
  REVISION_REQUESTED: { from: ['PENDING_REVIEW', 'APPROVED'], to: 'NEEDS_REVISION' },
} as const satisfies Record<string, { from: readonly IntelligenceReviewStatus[]; to: IntelligenceReviewStatus }> as Record<
  'SUBMITTED' | 'APPROVED' | 'REVISION_REQUESTED',
  { from: readonly IntelligenceReviewStatus[]; to: IntelligenceReviewStatus }
>;

/** A safety edit always needs a new submission; "needs revision" stays until the product is submitted again. */
function statusAfterEdit(status: IntelligenceReviewStatus, safetyChange: boolean): IntelligenceReviewStatus {
  return safetyChange && (status === 'APPROVED' || status === 'PENDING_REVIEW') ? 'DRAFT' : status;
}

function staleVersion(currentVersion?: number): AppError {
  return AppError.conflict('This product was changed by someone else. Reload it and try again.', {
    reason: 'STALE_VERSION',
    ...(currentVersion !== undefined && { currentVersion }),
  });
}

function invalid(problems: FieldProblem[]): AppError {
  return AppError.validation(problems, problems.map((p) => p.message).join('. '));
}

function relationKey(type: string, productId: string, relatedId: string): string {
  const pair = type === 'SIMILAR' ? [productId, relatedId].sort() : [productId, relatedId];
  return [type === 'SIMILAR' ? 'S' : 'C', ...pair].join(':');
}

function pick<T extends object>(source: T, fields: readonly string[]): IntelligencePatch {
  return Object.fromEntries(
    fields.filter((field) => (source as Record<string, unknown>)[field] !== undefined).map((field) => [field, (source as Record<string, unknown>)[field]]),
  ) as IntelligencePatch;
}

function operationsPatch(operations: BulkOperation[], state: IntelligenceState): IntelligencePatch {
  const patch: Record<string, unknown> = {};
  const idOf = (item: unknown) => (typeof item === 'string' ? item : (item as { ingredientId: string }).ingredientId);
  for (const { op, field, value } of operations) {
    if (op === 'SET' || op === 'REPLACE') patch[field] = value;
    else if (op === 'CLEAR') patch[field] = EMPTY_STATE[field];
    else {
      const values = value as unknown[];
      const ids = new Set(values.map(idOf));
      const others = (state[field] as unknown[]).filter((item) => !ids.has(idOf(item)));
      if (op === 'REMOVE') patch[field] = others;
      else {
        // ADD keeps existing entries exactly as they are.
        const existing = new Set((state[field] as unknown[]).map(idOf));
        patch[field] = [...(state[field] as unknown[]), ...values.filter((item) => !existing.has(idOf(item)))];
      }
    }
  }
  return patch as IntelligencePatch;
}

/** Inactive options are ignored everywhere, so a switched-off skin type no longer counts as "filled in". */
export function toState(record: EvaluationRecord): IntelligenceState {
  const row = record.intelligence;
  const scalars = row
    ? Object.fromEntries(Object.keys(EMPTY_STATE).filter((f) => !LIST_FIELDS.has(f as IntelligenceField)).map((f) => [f, row[f as keyof typeof row]]))
    : {};
  return {
    ...EMPTY_STATE,
    ...scalars,
    skinTypeIds: record.skinTypes.filter((t) => t.skinType.isActive).map((t) => t.skinType.id),
    skinConcernIds: record.skinConcerns.filter((c) => c.skinConcern.isActive).map((c) => c.skinConcern.id),
    beautyGoalIds: record.beautyGoals.filter((g) => g.beautyGoal.isActive).map((g) => g.beautyGoal.id),
    ingredients: record.intelligenceIngredients.map(({ ingredientId, isKey }) => ({ ingredientId, isKey })),
    allergens: record.allergens.map(({ ingredientId, presence }) => ({ ingredientId, presence })),
  };
}

function scalarColumns(state: IntelligenceState) {
  const { skinTypeIds: _t, skinConcernIds: _c, beautyGoalIds: _g, ingredients: _i, allergens: _a, ...columns } = state;
  return columns;
}

function toReview(record: EvaluationRecord): ReviewView {
  const row = record.intelligence;
  return {
    status: row?.reviewStatus ?? 'DRAFT',
    version: row?.version ?? 0,
    approvalCurrent: row?.reviewStatus === 'APPROVED' && row.approvedSafetyVersion === row.safetyVersion,
  };
}

/** Members of an inactive group do not count as belonging to it. */
function compositionOf(
  rows: Array<{ ingredientId: string; ingredient: { groups: Array<{ groupId: string; group: { isActive: boolean } }> } }>,
): ProductComposition {
  return {
    ingredientIds: new Set(rows.map((row) => row.ingredientId)),
    groupIds: new Set(rows.flatMap((row) => row.ingredient.groups.filter((g) => g.group.isActive).map((g) => g.groupId))),
  };
}

function isActiveProduct(product: { status: string; deletedAt: Date | null }): boolean {
  return product.status === 'ACTIVE' && product.deletedAt === null;
}

function recommendationEligibility(record: ProductRecord, state: IntelligenceState): Eligibility<RecommendationIneligibilityReason> {
  const reasons: RecommendationIneligibilityReason[] = [];
  if (!isActiveProduct(record)) reasons.push('PRODUCT_INACTIVE');
  if (!state.recommendationEnabled) reasons.push('RECOMMENDATION_DISABLED');
  return { eligible: reasons.length === 0, reasons };
}

function toProductRef(product: { id: string; name: string; nameAr: string | null; nameEn: string | null; sku: string | null; status: string }) {
  const { id, name, nameAr, nameEn, sku, status } = product;
  return { id, name, nameAr, nameEn, sku, status };
}

function toOption(option: { id: string; code: string; name: string; nameAr: string | null; nameEn: string | null; isActive: boolean }) {
  const { id, code, name, nameAr, nameEn, isActive } = option;
  return { id, code, nameAr, nameEn: nameEn ?? name, isActive };
}

function toStepRef(step: { id: string; code: string; nameAr: string; nameEn: string; isActive: boolean }) {
  const { id, code, nameAr, nameEn, isActive } = step;
  return { id, code, nameAr, nameEn, isActive };
}

export type { Completeness };

import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { CompatibilityEffect } from '../../generated/prisma/enums.js';
import { toPagination, toSkipTake } from '../admin/admin.utils.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import { isPrismaCode, toSubject, type ProductIntelligenceRepository } from './product-intelligence.repository.js';
import { contradictsOtherScope, EMPTY_STATE, applyPatch, findContradictions, rulePairKey } from './product-intelligence.rules.js';
import type { ProductIntelligenceService } from './product-intelligence.service.js';
import type { IntelligencePatch, RuleSubject } from './product-intelligence.types.js';
import {
  normalizeName,
  type CreateGroupInput,
  type CreateIngredientInput,
  type CreateRuleInput,
  type CreateStepInput,
  type CreateTaxonomyInput,
  type CreateTemplateInput,
  type IngredientListQuery,
  type LibraryListQuery,
  type RuleListQuery,
  type TaxonomyKind,
  type UpdateGroupInput,
  type UpdateIngredientInput,
  type UpdateRuleInput,
  type UpdateStepInput,
  type UpdateTaxonomyInput,
  type UpdateTemplateInput,
} from './product-intelligence.validation.js';

type Tx = Prisma.TransactionClient;

const MODULE = 'PRODUCT_INTELLIGENCE';

const ingredientInclude = {
  aliases: { select: { name: true }, orderBy: { name: 'asc' } },
  groups: { select: { group: { select: { id: true, code: true, nameAr: true, nameEn: true, isActive: true } } } },
  _count: { select: { products: true } },
} satisfies Prisma.IngredientInclude;

const groupInclude = {
  members: { select: { ingredient: { select: { id: true, nameEn: true, nameAr: true, isActive: true } } } },
} satisfies Prisma.IngredientGroupInclude;

const sideSelect = { select: { id: true, nameEn: true, nameAr: true, isActive: true } } as const;
const ruleInclude = {
  leftIngredient: sideSelect,
  leftGroup: sideSelect,
  rightIngredient: sideSelect,
  rightGroup: sideSelect,
  skinType: { select: { id: true, code: true, name: true, nameAr: true, nameEn: true } },
  approvedBy: { select: { id: true, fullName: true } },
} satisfies Prisma.CompatibilityRuleInclude;

type IngredientRow = Prisma.IngredientGetPayload<{ include: typeof ingredientInclude }>;
type GroupRow = Prisma.IngredientGroupGetPayload<{ include: typeof groupInclude }>;
type RuleRow = Prisma.CompatibilityRuleGetPayload<{ include: typeof ruleInclude }>;

/**
 * Data shared by many products. Changes that can affect safe use re-open the review of every product they touch, in the
 * same transaction as the change itself.
 */
export class IntelligenceLibraryService {
  constructor(
    private readonly repository: ProductIntelligenceRepository,
    private readonly products: ProductIntelligenceService,
    private readonly auditService: AuditService,
  ) {}

  private get db() {
    return this.repository.prisma;
  }

  /** Everything the product form needs to fill its selects, in one request. Ingredients are searched separately. */
  async getOptions() {
    const order = [{ sortOrder: 'asc' }, { name: 'asc' }] as const;
    const select = { id: true, code: true, name: true, nameAr: true, nameEn: true } as const;
    const [skinTypes, skinConcerns, beautyGoals, routineSteps, ingredientGroups, templates] = await Promise.all([
      this.db.skinType.findMany({ where: { isActive: true }, orderBy: [...order], select }),
      this.db.skinConcern.findMany({ where: { isActive: true, canonicalId: null }, orderBy: [...order], select }),
      this.db.beautyGoal.findMany({ where: { isActive: true }, orderBy: [...order], select }),
      this.db.routineStepDefinition.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      this.db.ingredientGroup.findMany({ where: { isActive: true }, orderBy: { nameEn: 'asc' }, select: { id: true, code: true, nameAr: true, nameEn: true } }),
      this.db.intelligenceTemplate.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, description: true } }),
    ]);
    const localized = (rows: typeof skinTypes) => rows.map(({ name, ...row }) => ({ ...row, nameEn: row.nameEn ?? name }));
    return {
      skinTypes: localized(skinTypes),
      skinConcerns: localized(skinConcerns),
      beautyGoals: localized(beautyGoals),
      routineSteps: routineSteps.map(toStep),
      ingredientGroups,
      templates,
    };
  }

  // ---------------------------------------------------------------------------
  // Ingredients
  // ---------------------------------------------------------------------------

  async listIngredients(query: IngredientListQuery) {
    const where: Prisma.IngredientWhereInput = {
      ...(query.isActive !== undefined && { isActive: query.isActive }),
      ...(query.isAllergen !== undefined && { isAllergen: query.isAllergen }),
      ...(query.groupId && { groups: { some: { groupId: query.groupId } } }),
      ...(query.search && {
        OR: [
          { nameEn: { contains: query.search } },
          { nameAr: { contains: query.search } },
          { aliases: { some: { name: { contains: query.search } } } },
        ],
      }),
    };
    const [items, total] = await Promise.all([
      this.db.ingredient.findMany({ where, orderBy: [{ nameEn: 'asc' }, { id: 'asc' }], ...toSkipTake(query), include: ingredientInclude }),
      this.db.ingredient.count({ where }),
    ]);
    return { items: items.map(toIngredient), pagination: toPagination(query, total) };
  }

  async createIngredient(input: CreateIngredientInput, audit: AuditActorContext) {
    const { aliases = [], groupIds = [], nameEn, ...data } = input;
    const id = generateUuidV7();
    await this.unique('An ingredient with this name or alias already exists', () =>
      this.repository.transaction(async (tx) => {
        await this.assertNamesFree([nameEn, ...aliases], null, tx);
        await tx.ingredient.create({ data: { ...data, id, nameEn, normalizedName: normalizeName(nameEn) }, select: { id: true } });
        await this.setAliases(id, aliases, tx);
        await this.setGroupsOfIngredient(id, groupIds, audit, tx);
      }),
    );
    const created = await this.requireIngredient(id);
    await this.audit(audit, 'INGREDIENT_CREATED', 'Ingredient', id, null, created);
    return created;
  }

  async updateIngredient(id: string, input: UpdateIngredientInput, audit: AuditActorContext) {
    const before = await this.requireIngredient(id);
    const { expectedVersion, aliases, groupIds, ...data } = input;
    await this.unique('An ingredient with this name or alias already exists', () =>
      this.claimed(before, expectedVersion, async (tx) => {
        const { count } = await tx.ingredient.updateMany({
          where: { id, version: expectedVersion },
          data: { ...data, ...(data.nameEn !== undefined && { normalizedName: normalizeName(data.nameEn) }), version: { increment: 1 } },
        });
        if (count === 0) throw staleRecord();
        if (data.nameEn !== undefined || aliases) {
          await this.assertNamesFree([data.nameEn ?? before.nameEn, ...(aliases ?? before.aliases)], id, tx);
        }
        if (aliases) await this.setAliases(id, aliases, tx);
        if (groupIds) await this.setGroupsOfIngredient(id, groupIds, audit, tx);

        // Names, aliases and the source are descriptive; these fields change what a reviewer approved.
        const safety = (['isAllergen', 'isActive', 'warningAr', 'warningEn'] as const).some(
          (field) => data[field] !== undefined && data[field] !== before[field],
        );
        if (safety) {
          await this.repository.invalidateProducts(
            { OR: [{ intelligenceIngredients: { some: { ingredientId: id } } }, { allergens: { some: { ingredientId: id } } }] },
            { reason: `Ingredient changed: ${data.nameEn ?? before.nameEn}`, actorId: audit.adminId },
            tx,
          );
        }
      }),
    );
    const after = await this.requireIngredient(id);
    await this.audit(audit, 'INGREDIENT_UPDATED', 'Ingredient', id, before, after);
    return after;
  }

  private async requireIngredient(id: string) {
    const row = await this.db.ingredient.findUnique({ where: { id }, include: ingredientInclude });
    if (!row) throw AppError.notFound('Ingredient not found');
    return toIngredient(row);
  }

  /** A name may be used once in the whole library, whether as a main name or as an alias. */
  private async assertNamesFree(names: string[], ownId: string | null, tx: Tx) {
    const normalized = names.map(normalizeName);
    if (new Set(normalized).size !== normalized.length) {
      throw AppError.unprocessableEntity('An alias repeats the name or another alias');
    }
    const [byName, byAlias] = await Promise.all([
      tx.ingredient.findFirst({ where: { normalizedName: { in: normalized }, ...(ownId && { id: { not: ownId } }) }, select: { nameEn: true } }),
      tx.ingredientAlias.findFirst({
        where: { normalizedName: { in: normalized }, ...(ownId && { ingredientId: { not: ownId } }) },
        select: { ingredient: { select: { nameEn: true } } },
      }),
    ]);
    const owner = byName?.nameEn ?? byAlias?.ingredient.nameEn;
    if (owner) throw AppError.conflict(`This name is already used by "${owner}"`);
  }

  private async setAliases(ingredientId: string, aliases: string[], tx: Tx) {
    await tx.ingredientAlias.deleteMany({ where: { ingredientId } });
    await tx.ingredientAlias.createMany({
      data: aliases.map((name) => ({ id: generateUuidV7(), ingredientId, name, normalizedName: normalizeName(name) })),
    });
  }

  private async setGroupsOfIngredient(ingredientId: string, groupIds: string[], audit: AuditActorContext, tx: Tx) {
    const found = await tx.ingredientGroup.count({ where: { id: { in: groupIds } } });
    if (found !== groupIds.length) throw AppError.unprocessableEntity('A selected ingredient group does not exist');
    const current = await tx.ingredientGroupMember.findMany({ where: { ingredientId }, select: { groupId: true } });
    const before = current.map((row) => row.groupId);
    const changed = symmetricDifference(before, groupIds);
    if (changed.length === 0) return;
    await tx.ingredientGroupMember.deleteMany({ where: { ingredientId } });
    await tx.ingredientGroupMember.createMany({ data: groupIds.map((groupId) => ({ groupId, ingredientId })) });
    // Membership belongs to both sides, so an edit of the group that is open elsewhere must become stale too.
    await tx.ingredientGroup.updateMany({ where: { id: { in: changed } }, data: { version: { increment: 1 } } });
    await this.invalidateForMembership(changed, [ingredientId], audit, tx);
  }

  // ---------------------------------------------------------------------------
  // Ingredient groups
  // ---------------------------------------------------------------------------

  async listGroups(query: LibraryListQuery) {
    const where: Prisma.IngredientGroupWhereInput = {
      ...(query.isActive !== undefined && { isActive: query.isActive }),
      ...(query.search && {
        OR: [{ nameEn: { contains: query.search } }, { nameAr: { contains: query.search } }, { code: { contains: query.search } }],
      }),
    };
    const [items, total] = await Promise.all([
      this.db.ingredientGroup.findMany({ where, orderBy: [{ nameEn: 'asc' }, { id: 'asc' }], ...toSkipTake(query), include: groupInclude }),
      this.db.ingredientGroup.count({ where }),
    ]);
    return { items: items.map(toGroup), pagination: toPagination(query, total) };
  }

  async createGroup({ ingredientIds = [], ...data }: CreateGroupInput, audit: AuditActorContext) {
    const id = generateUuidV7();
    await this.unique('An ingredient group with this code already exists', () =>
      this.repository.transaction(async (tx) => {
        await this.assertIngredientsExist(ingredientIds, tx);
        await tx.ingredientGroup.create({ data: { ...data, id }, select: { id: true } });
        await tx.ingredientGroupMember.createMany({ data: ingredientIds.map((ingredientId) => ({ groupId: id, ingredientId })) });
        await tx.ingredient.updateMany({ where: { id: { in: ingredientIds } }, data: { version: { increment: 1 } } });
      }),
    );
    const created = await this.requireGroup(id);
    await this.audit(audit, 'INGREDIENT_GROUP_CREATED', 'IngredientGroup', id, null, created);
    return created;
  }

  async updateGroup(id: string, { expectedVersion, ingredientIds, ...data }: UpdateGroupInput, audit: AuditActorContext) {
    const before = await this.requireGroup(id);
    await this.claimed(before, expectedVersion, async (tx) => {
      const { count } = await tx.ingredientGroup.updateMany({
        where: { id, version: expectedVersion },
        data: { ...data, version: { increment: 1 } },
      });
      if (count === 0) throw staleRecord();
      const current = before.ingredients.map((i) => i.id);
      if (ingredientIds) {
        await this.assertIngredientsExist(ingredientIds, tx);
        await tx.ingredientGroupMember.deleteMany({ where: { groupId: id } });
        await tx.ingredientGroupMember.createMany({ data: ingredientIds.map((ingredientId) => ({ groupId: id, ingredientId })) });
        await tx.ingredient.updateMany({
          where: { id: { in: symmetricDifference(current, ingredientIds) } },
          data: { version: { increment: 1 } },
        });
      }
      const switched = data.isActive !== undefined && data.isActive !== before.isActive;
      const affected = switched ? [...current, ...(ingredientIds ?? [])] : symmetricDifference(current, ingredientIds ?? current);
      if (affected.length > 0) await this.invalidateForMembership([id], affected, audit, tx);
    });
    const after = await this.requireGroup(id);
    await this.audit(audit, 'INGREDIENT_GROUP_UPDATED', 'IngredientGroup', id, before, after);
    return after;
  }

  private async requireGroup(id: string) {
    const row = await this.db.ingredientGroup.findUnique({ where: { id }, include: groupInclude });
    if (!row) throw AppError.notFound('Ingredient group not found');
    return toGroup(row);
  }

  private async assertIngredientsExist(ids: string[], tx: Tx) {
    if ((await tx.ingredient.count({ where: { id: { in: ids } } })) !== ids.length) {
      throw AppError.unprocessableEntity('A selected ingredient does not exist');
    }
  }

  /** Group membership only matters for products while an approved rule uses the group. */
  private async invalidateForMembership(groupIds: string[], ingredientIds: string[], audit: AuditActorContext, tx: Tx) {
    const rules = await tx.compatibilityRule.count({
      where: { status: 'APPROVED', isActive: true, OR: [{ leftGroupId: { in: groupIds } }, { rightGroupId: { in: groupIds } }] },
    });
    if (rules === 0) return;
    await this.repository.invalidateProducts(
      { intelligenceIngredients: { some: { ingredientId: { in: ingredientIds } } } },
      { reason: 'The members of an ingredient group used by an approved rule changed', actorId: audit.adminId },
      tx,
    );
  }

  // ---------------------------------------------------------------------------
  // Routine steps
  // ---------------------------------------------------------------------------

  async listSteps() {
    const rows = await this.db.routineStepDefinition.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    return { items: rows.map(toStep) };
  }

  async createStep(input: CreateStepInput, audit: AuditActorContext) {
    assertStepPeriod(input.defaultMorning ?? true, input.defaultEvening ?? true);
    const id = generateUuidV7();
    const row = await this.unique('A routine step with this code already exists', () =>
      this.db.routineStepDefinition.create({ data: { ...input, id } }),
    );
    await this.audit(audit, 'ROUTINE_STEP_CREATED', 'RoutineStepDefinition', id, null, toStep(row));
    return toStep(row);
  }

  async updateStep(id: string, { expectedVersion, ...input }: UpdateStepInput, audit: AuditActorContext) {
    const before = await this.db.routineStepDefinition.findUnique({ where: { id } });
    if (!before) throw AppError.notFound('Routine step not found');
    if (before.isCore && input.isActive === false) {
      throw AppError.unprocessableEntity('Cleanser, moisturizer and sunscreen are core steps and cannot be deactivated');
    }
    assertStepPeriod(input.defaultMorning ?? before.defaultMorning, input.defaultEvening ?? before.defaultEvening);
    const { count } = await this.db.routineStepDefinition.updateMany({
      where: { id, version: expectedVersion },
      data: { ...input, version: { increment: 1 } },
    });
    if (count === 0) throw staleRecord();
    const row = await this.db.routineStepDefinition.findUniqueOrThrow({ where: { id } });
    await this.audit(audit, 'ROUTINE_STEP_UPDATED', 'RoutineStepDefinition', id, toStep(before), toStep(row));
    return toStep(row);
  }

  // ---------------------------------------------------------------------------
  // Compatibility rules
  // ---------------------------------------------------------------------------

  async listRules(query: RuleListQuery) {
    const named = (search: string) => ({ is: { OR: [{ nameEn: { contains: search } }, { nameAr: { contains: search } }] } });
    const where: Prisma.CompatibilityRuleWhereInput = {
      ...(query.scope && { scope: query.scope }),
      ...(query.effect && { effect: query.effect }),
      ...(query.status && { status: query.status }),
      ...(query.isActive !== undefined && { isActive: query.isActive }),
      ...(query.search && {
        OR: [
          { reasonEn: { contains: query.search } },
          { reasonAr: { contains: query.search } },
          { leftIngredient: named(query.search) },
          { rightIngredient: named(query.search) },
          { leftGroup: named(query.search) },
          { rightGroup: named(query.search) },
        ],
      }),
    };
    const [items, total] = await Promise.all([
      this.db.compatibilityRule.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...toSkipTake(query), include: ruleInclude }),
      this.db.compatibilityRule.count({ where }),
    ]);
    return { items: items.map(toRule), pagination: toPagination(query, total) };
  }

  /** New rules are drafts: they have no effect until someone with the approval permission approves them. */
  async createRule(input: CreateRuleInput, audit: AuditActorContext) {
    const { left, right, scope, skinTypeId, ...content } = input;
    const id = generateUuidV7();
    await this.unique('A rule for this pair and scope already exists', () =>
      this.repository.transaction(async (tx) => {
        await this.assertSubjectActive(left, tx);
        if (right) await this.assertSubjectActive(right, tx);
        if (skinTypeId && !(await tx.skinType.findFirst({ where: { id: skinTypeId, isActive: true }, select: { id: true } }))) {
          throw AppError.unprocessableEntity('The selected skin type does not exist or is inactive');
        }
        await this.assertNoContradiction({ scope, effect: input.effect, left, right }, tx);
        await tx.compatibilityRule.create({
          data: {
            ...content,
            id,
            scope,
            skinTypeId,
            pairKey: rulePairKey(scope, left, right, skinTypeId),
            ...(left.type === 'INGREDIENT' ? { leftIngredientId: left.id } : { leftGroupId: left.id }),
            ...(right && (right.type === 'INGREDIENT' ? { rightIngredientId: right.id } : { rightGroupId: right.id })),
          },
          select: { id: true },
        });
      }),
    );
    const created = toRule(await this.requireRule(id));
    await this.audit(audit, 'COMPATIBILITY_RULE_CREATED', 'CompatibilityRule', id, null, created);
    return created;
  }

  /** An approved rule is in force, so it has to be withdrawn (approval permission) before its content can change. */
  async updateRule(id: string, { expectedVersion, ...data }: UpdateRuleInput, audit: AuditActorContext) {
    const before = await this.requireRule(id);
    if (before.status === 'APPROVED') throw AppError.conflict('Withdraw the approval before editing this rule');
    await this.repository.transaction(async (tx) => {
      if (data.effect) await this.assertNoContradiction({ ...subjectsOf(before), scope: before.scope, effect: data.effect }, tx);
      const { count } = await tx.compatibilityRule.updateMany({
        where: { id, version: expectedVersion, status: 'DRAFT' },
        data: { ...data, version: { increment: 1 } },
      });
      if (count === 0) throw staleRecord();
    });
    const after = toRule(await this.requireRule(id));
    await this.audit(audit, 'COMPATIBILITY_RULE_UPDATED', 'CompatibilityRule', id, toRule(before), after);
    return after;
  }

  async approveRule(id: string, expectedVersion: number, audit: AuditActorContext) {
    return this.setRuleStatus(id, expectedVersion, 'APPROVED', audit);
  }

  async withdrawRule(id: string, expectedVersion: number, audit: AuditActorContext) {
    return this.setRuleStatus(id, expectedVersion, 'DRAFT', audit);
  }

  private async setRuleStatus(id: string, expectedVersion: number, status: 'APPROVED' | 'DRAFT', audit: AuditActorContext) {
    const before = await this.requireRule(id);
    if (before.status === status) throw AppError.conflict(`This rule is already ${status === 'APPROVED' ? 'approved' : 'a draft'}`);
    if (status === 'APPROVED' && !before.isActive) throw AppError.conflict('Activate the rule before approving it');
    const impact = await this.repository.transaction(async (tx) => {
      const subjects = subjectsOf(before);
      if (status === 'APPROVED') await this.assertNoContradiction({ ...subjects, scope: before.scope, effect: before.effect }, tx);
      const { count } = await tx.compatibilityRule.updateMany({
        where: { id, version: expectedVersion, status: before.status },
        data: {
          status,
          version: { increment: 1 },
          approvedById: status === 'APPROVED' ? audit.adminId : null,
          approvedAt: status === 'APPROVED' ? new Date() : null,
        },
      });
      if (count === 0) throw staleRecord();
      const containing = [subjects.left, ...(subjects.right ? [subjects.right] : [])].map(productsContaining);
      return this.repository.invalidateProducts(
        { OR: containing },
        { reason: `Compatibility rule ${status === 'APPROVED' ? 'approved' : 'withdrawn'}: ${before.reasonEn}`.slice(0, 1000), actorId: audit.adminId },
        tx,
      );
    });
    const after = toRule(await this.requireRule(id));
    await this.audit(
      audit,
      status === 'APPROVED' ? 'COMPATIBILITY_RULE_APPROVED' : 'COMPATIBILITY_RULE_WITHDRAWN',
      'CompatibilityRule',
      id,
      toRule(before),
      { ...after, impact },
    );
    return { ...after, impact };
  }

  private async requireRule(id: string): Promise<RuleRow> {
    const row = await this.db.compatibilityRule.findUnique({ where: { id }, include: ruleInclude });
    if (!row) throw AppError.notFound('Compatibility rule not found');
    return row;
  }

  private async assertSubjectActive(subject: RuleSubject, tx: Tx) {
    const where = { id: subject.id, isActive: true };
    const row =
      subject.type === 'INGREDIENT'
        ? await tx.ingredient.findFirst({ where, select: { id: true } })
        : await tx.ingredientGroup.findFirst({ where, select: { id: true } });
    if (!row) throw AppError.unprocessableEntity('A selected ingredient or group does not exist or is inactive');
  }

  private async assertNoContradiction(
    rule: { scope: CreateRuleInput['scope']; effect: CompatibilityEffect; left: RuleSubject; right: RuleSubject | null },
    tx: Tx,
  ) {
    if (rule.scope === 'SKIN_TYPE') return;
    const otherScope = rule.scope === 'SAME_ROUTINE' ? 'SAME_PERIOD' : 'SAME_ROUTINE';
    const other = await tx.compatibilityRule.findUnique({
      where: { pairKey: rulePairKey(otherScope, rule.left, rule.right, null) },
      select: { id: true, scope: true, effect: true, isActive: true },
    });
    if (other?.isActive && contradictsOtherScope(rule.scope, rule.effect, other)) {
      throw AppError.conflict('This contradicts the existing rule for the same pair', { ruleId: other.id });
    }
  }

  // ---------------------------------------------------------------------------
  // Templates
  // ---------------------------------------------------------------------------

  async listTemplates(query: LibraryListQuery) {
    const where: Prisma.IntelligenceTemplateWhereInput = {
      ...(query.isActive !== undefined && { isActive: query.isActive }),
      ...(query.search && { OR: [{ name: { contains: query.search } }, { description: { contains: query.search } }] }),
    };
    const [items, total] = await Promise.all([
      this.db.intelligenceTemplate.findMany({ where, orderBy: [{ name: 'asc' }], ...toSkipTake(query) }),
      this.db.intelligenceTemplate.count({ where }),
    ]);
    return { items, pagination: toPagination(query, total) };
  }

  async createTemplate(input: CreateTemplateInput, audit: AuditActorContext) {
    const fields = await this.checkTemplateFields(input.fields as IntelligencePatch);
    const id = generateUuidV7();
    const row = await this.unique('A template with this name already exists', () =>
      this.db.intelligenceTemplate.create({ data: { ...input, id, fields } }),
    );
    await this.audit(audit, 'INTELLIGENCE_TEMPLATE_CREATED', 'IntelligenceTemplate', id, null, row);
    return row;
  }

  async updateTemplate(id: string, { expectedVersion, fields, ...data }: UpdateTemplateInput, audit: AuditActorContext) {
    const before = await this.requireTemplate(id);
    const checked = fields ? await this.checkTemplateFields(fields as IntelligencePatch) : undefined;
    const { count } = await this.unique('A template with this name already exists', () =>
      this.db.intelligenceTemplate.updateMany({
        where: { id, version: expectedVersion },
        data: { ...data, ...(checked && { fields: checked }), version: { increment: 1 } },
      }),
    );
    if (count === 0) throw staleRecord();
    const after = await this.requireTemplate(id);
    await this.audit(audit, 'INTELLIGENCE_TEMPLATE_UPDATED', 'IntelligenceTemplate', id, before, after);
    return after;
  }

  private async requireTemplate(id: string) {
    const row = await this.db.intelligenceTemplate.findUnique({ where: { id } });
    if (!row) throw AppError.notFound('Template not found');
    return row;
  }

  private async checkTemplateFields(fields: IntelligencePatch): Promise<Prisma.InputJsonValue> {
    const problems = findContradictions(applyPatch(EMPTY_STATE, fields), new Set());
    const [types, concerns, goals, step] = await Promise.all([
      this.repository.findSkinTypes(fields.skinTypeIds ?? []),
      this.repository.findConcerns(fields.skinConcernIds ?? []),
      this.repository.findGoals(fields.beautyGoalIds ?? []),
      fields.routineStepId ? this.repository.findStep(fields.routineStepId) : null,
    ]);
    const missing = (ids: string[] | undefined, rows: Array<{ id: string; isActive: boolean }>) =>
      (ids ?? []).some((id) => !rows.some((row) => row.id === id && row.isActive));
    if (missing(fields.skinTypeIds, types)) problems.push({ path: 'skinTypeIds', message: 'A selected skin type does not exist or is inactive' });
    if (missing(fields.skinConcernIds, concerns)) problems.push({ path: 'skinConcernIds', message: 'A selected concern does not exist or is inactive' });
    if (missing(fields.beautyGoalIds, goals)) problems.push({ path: 'beautyGoalIds', message: 'A selected goal does not exist or is inactive' });
    if (fields.routineStepId && !step?.isActive) problems.push({ path: 'routineStepId', message: 'The selected routine step does not exist or is inactive' });
    if (problems.length > 0) throw AppError.validation(problems, problems.map((p) => p.message).join('. '));
    return fields as unknown as Prisma.InputJsonValue;
  }

  // ---------------------------------------------------------------------------
  // Skin types, concerns and goals
  // ---------------------------------------------------------------------------

  /** Merged concerns are shown under the option they belong to; they cannot be edited or listed on their own. */
  async listTaxonomy(kind: TaxonomyKind) {
    const orderBy: Array<{ sortOrder: 'asc' } | { name: 'asc' }> = [{ sortOrder: 'asc' }, { name: 'asc' }];
    if (kind === 'skin-types') {
      const rows = await this.db.skinType.findMany({ orderBy, include: { _count: { select: { productSkinTypes: true } } } });
      return { items: rows.map(({ _count, ...row }) => toTaxonomy(row, _count.productSkinTypes, [])) };
    }
    if (kind === 'beauty-goals') {
      const rows = await this.db.beautyGoal.findMany({ orderBy, include: { _count: { select: { productBeautyGoals: true } } } });
      return { items: rows.map(({ _count, ...row }) => toTaxonomy(row, _count.productBeautyGoals, [])) };
    }
    const rows = await this.db.skinConcern.findMany({
      where: { canonicalId: null },
      orderBy,
      include: { _count: { select: { productSkinConcerns: true } }, aliases: { select: { id: true, code: true, name: true } } },
    });
    return { items: rows.map(({ _count, aliases, ...row }) => toTaxonomy(row, _count.productSkinConcerns, aliases)) };
  }

  async createTaxonomy(kind: TaxonomyKind, input: CreateTaxonomyInput, audit: AuditActorContext) {
    const id = generateUuidV7();
    const data = { ...taxonomyColumns(kind, input), id, code: input.code, name: input.nameEn };
    await this.unique('An option with this code already exists', async () => {
      if (kind === 'skin-types') await this.db.skinType.create({ data });
      else if (kind === 'skin-concerns') await this.db.skinConcern.create({ data });
      else await this.db.beautyGoal.create({ data });
    });
    return this.auditedTaxonomy(kind, id, 'TAXONOMY_OPTION_CREATED', null, audit);
  }

  async updateTaxonomy(kind: TaxonomyKind, id: string, { expectedVersion, ...input }: UpdateTaxonomyInput, audit: AuditActorContext) {
    const before = (await this.listTaxonomy(kind)).items.find((item) => item.id === id);
    if (!before) throw AppError.notFound('Option not found');
    const data = { ...taxonomyColumns(kind, input), version: { increment: 1 } };
    const switched = input.isActive !== undefined && input.isActive !== before.isActive;
    const tagged: Prisma.ProductWhereInput =
      kind === 'skin-types'
        ? { skinTypes: { some: { skinTypeId: id } } }
        : kind === 'skin-concerns'
          ? { skinConcerns: { some: { skinConcernId: id } } }
          : { beautyGoals: { some: { beautyGoalId: id } } };

    await this.claimed(before, expectedVersion, async (tx) => {
      const where = { id, version: expectedVersion };
      const { count } =
        kind === 'skin-types'
          ? await tx.skinType.updateMany({ where, data })
          : kind === 'skin-concerns'
            ? await tx.skinConcern.updateMany({ where, data })
            : await tx.beautyGoal.updateMany({ where, data });
      if (count === 0) throw staleRecord();
      if (!switched) return;
      if (kind === 'skin-types') {
        await this.repository.invalidateProducts(
          tagged,
          { reason: `Skin type ${input.isActive ? 'activated' : 'deactivated'}: ${before.nameEn}`, actorId: audit.adminId },
          tx,
        );
      }
      await this.products.refreshCompleteness(tagged, tx);
    });
    return this.auditedTaxonomy(kind, id, 'TAXONOMY_OPTION_UPDATED', before, audit);
  }

  private async auditedTaxonomy(kind: TaxonomyKind, id: string, action: string, before: unknown, audit: AuditActorContext) {
    const after = (await this.listTaxonomy(kind)).items.find((item) => item.id === id);
    if (!after) throw AppError.notFound('Option not found');
    await this.audit(audit, action, kind, id, before, after);
    return after;
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * Runs an edit of a shared record. The work must first claim `expectedVersion` with a conditional update, which locks
   * the row, so of two edits based on the same copy exactly one succeeds. Two edits that touch each other's records in
   * opposite order make the database cancel one of them; that one is reported the same way.
   */
  private async claimed(before: { version: number }, expectedVersion: number, work: (tx: Tx) => Promise<void>): Promise<void> {
    if (before.version !== expectedVersion) throw staleRecord();
    try {
      await this.repository.transaction(work);
    } catch (error) {
      if (isPrismaCode(error, 'P2034')) throw staleRecord();
      throw error;
    }
  }

  private async unique<T>(message: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isPrismaCode(error, 'P2002')) throw AppError.conflict(message);
      throw error;
    }
  }

  private audit(context: AuditActorContext, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
    const json = (value: unknown) => (value === null ? null : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue));
    return this.auditService.log({ ...context, action, module: MODULE, entityType, entityId, oldValue: json(before), newValue: json(after) });
  }
}

function taxonomyColumns(kind: TaxonomyKind, input: Omit<UpdateTaxonomyInput, 'expectedVersion'>) {
  const { nameEn, nameAr, sortOrder, isActive, descriptionEn, descriptionAr } = input;
  return {
    // `name` and `description` are what the public API returns, so they always follow the English text.
    ...(nameEn !== undefined && { name: nameEn, nameEn }),
    ...(nameAr !== undefined && { nameAr }),
    ...(sortOrder !== undefined && { sortOrder }),
    ...(isActive !== undefined && { isActive }),
    ...(kind !== 'beauty-goals' && {
      ...(descriptionEn !== undefined && { description: descriptionEn, descriptionEn }),
      ...(descriptionAr !== undefined && { descriptionAr }),
    }),
  };
}

function toTaxonomy(
  row: { id: string; code: string; name: string; nameAr: string | null; nameEn: string | null; descriptionAr?: string | null; descriptionEn?: string | null; sortOrder: number; isActive: boolean; version: number },
  productCount: number,
  mergedOptions: Array<{ id: string; code: string; name: string }>,
) {
  return {
    id: row.id,
    code: row.code,
    nameAr: row.nameAr,
    nameEn: row.nameEn ?? row.name,
    descriptionAr: row.descriptionAr ?? null,
    descriptionEn: row.descriptionEn ?? null,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    version: row.version,
    productCount,
    mergedOptions,
  };
}

function toStep(row: Prisma.RoutineStepDefinitionGetPayload<object>) {
  const { id, code, nameAr, nameEn, sortOrder, defaultMorning, defaultEvening, isCore, isActive, version } = row;
  return { id, code, nameAr, nameEn, sortOrder, defaultMorning, defaultEvening, isCore, isActive, version };
}

function assertStepPeriod(morning: boolean, evening: boolean) {
  if (!morning && !evening) throw AppError.unprocessableEntity('A routine step needs at least one of morning and evening');
}

function toIngredient({ aliases, groups, _count, normalizedName: _normalizedName, ...row }: IngredientRow) {
  return { ...row, aliases: aliases.map((a) => a.name), groups: groups.map((g) => g.group), productCount: _count.products };
}

function toGroup({ members, ...row }: GroupRow) {
  return { ...row, ingredients: members.map((m) => m.ingredient).sort((a, b) => a.nameEn.localeCompare(b.nameEn)) };
}

function subjectsOf(row: RuleRow): { left: RuleSubject; right: RuleSubject | null } {
  return { left: toSubject(row.leftIngredientId, row.leftGroupId)!, right: toSubject(row.rightIngredientId, row.rightGroupId) };
}

function toRule(row: RuleRow) {
  const side = (ingredient: RuleRow['leftIngredient'], group: RuleRow['leftGroup']) =>
    ingredient ? { type: 'INGREDIENT' as const, ...ingredient } : group ? { type: 'GROUP' as const, ...group } : null;
  return {
    id: row.id,
    scope: row.scope,
    effect: row.effect,
    left: side(row.leftIngredient, row.leftGroup),
    right: side(row.rightIngredient, row.rightGroup),
    skinType: row.skinType ? { id: row.skinType.id, code: row.skinType.code, nameAr: row.skinType.nameAr, nameEn: row.skinType.nameEn ?? row.skinType.name } : null,
    reasonAr: row.reasonAr,
    reasonEn: row.reasonEn,
    sourceReference: row.sourceReference,
    status: row.status,
    isActive: row.isActive,
    version: row.version,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function productsContaining(subject: RuleSubject): Prisma.ProductWhereInput {
  return subject.type === 'INGREDIENT'
    ? { intelligenceIngredients: { some: { ingredientId: subject.id } } }
    : { intelligenceIngredients: { some: { ingredient: { groups: { some: { groupId: subject.id } } } } } };
}

function symmetricDifference(a: string[], b: string[]): string[] {
  return [...a.filter((id) => !b.includes(id)), ...b.filter((id) => !a.includes(id))];
}

function staleRecord(): AppError {
  return AppError.conflict('This was changed by someone else. Reload it and try again.', { reason: 'STALE_VERSION' });
}

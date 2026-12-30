import { AppError } from '../../common/errors/AppError.js';
import { hashRequestPayload, idempotencyKeyConflict } from '../../common/utils/idempotency.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { CartService } from '../cart/cart.service.js';
import type { JobQueue } from '../jobs/job-queue.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import type { CountEvent } from '../skin-intelligence/counters.js';
import { discardReminderJobs, lockCustomer } from '../skin-profile/skin-data-erasure.js';
import type { SkinProfileContext, SkinProfileContextService } from '../skin-profile/skin-profile-context.service.js';
import {
  blockReasons,
  cautionsFor,
  ENGINE_VERSION,
  exclusionReasons,
  fitsSlot,
  isConfirmed,
  isDaily,
  scoreCandidate,
  byPreference,
  type Caution,
  type GapReason,
  type Scored,
  type SelectionReason,
} from './routine-engine.js';
import type { LoadedProducts, RoutinePlan, RoutinePlanner } from './routine-planner.js';
import { RoutineReminders } from './routine-reminders.js';
import { dayProblem } from './routine-schedule.js';
import { DEFAULT_ROUTINE_CONFIG, type RoutineSettingsService } from './routine-settings.js';
import type { Period } from './routine-template.js';
import { explain, type NoticeCode } from './routine-texts.js';
import { assessRoutine, type Assessment } from './routine-validity.js';
import type { RoutineRecord, RoutineRepository, Tx } from './routine.repository.js';
import type { AddToCartInput, GenerateRoutineInput, ReplaceStepInput, RoutineListQuery, ScheduleInput } from './routine.validation.js';
import { explainAll, isAvailable, toProductView, toRoutineView, type GenerationOutcome, type RoutineView } from './routine.view.js';

const MAX_ATTEMPTS = 3;
const MAX_ALTERNATIVES = 10;
const DAY_MS = 24 * 60 * 60_000;

/** Something the plan was based on changed before it could be saved: plan again. */
class PlanOutdated extends Error {}

type StepRow = Omit<Prisma.RoutineStepUncheckedCreateWithoutRoutineInput, 'id'>;

interface Generated {
  result: GenerationResult;
  created: boolean;
  replayed: boolean;
}

export interface GenerationResult {
  outcome: GenerationOutcome;
  reasons: Array<ReturnType<typeof explain>>;
  routine: RoutineView | null;
}

const outdated = () => AppError.conflict('Your answers have changed since this routine was made. Make a new routine first.', { reason: 'ROUTINE_OUTDATED' });
const needsReview = () => AppError.conflict('This routine must be checked again before it can be used.', { reason: 'ROUTINE_NEEDS_REVIEW' });
const stale = () => AppError.conflict('This routine was changed somewhere else. Reload it and try again.', { reason: 'STALE_VERSION' });
const notFound = () => AppError.notFound('Routine not found');

export class RoutineService {
  private readonly reminders: RoutineReminders;

  constructor(
    private readonly repository: RoutineRepository,
    private readonly planner: RoutinePlanner,
    private readonly profiles: SkinProfileContextService,
    private readonly cart: CartService,
    jobs: JobQueue,
    notifications: NotificationPublisher,
    released: boolean,
    private readonly now: () => Date = () => new Date(),
    private readonly settings: Pick<RoutineSettingsService, 'getConfig'> = { getConfig: async () => DEFAULT_ROUTINE_CONFIG },
    private readonly count: CountEvent = () => undefined,
  ) {
    this.reminders = new RoutineReminders(
      repository, jobs, notifications,
      async (routine) => (await this.assess(routine)).assessment,
      async (userId, tx) => {
        const rows = await tx.$queryRaw<unknown[]>`SELECT id FROM users WHERE id = ${userId} AND deleted_at IS NULL AND status = 'ACTIVE' FOR UPDATE`;
        return rows.length > 0 && ((await profiles.getContext(userId, tx))?.personalization.allowed ?? false);
      },
      released,
      async () => (await settings.getConfig()).reminderMaxDelayMinutes * 60_000,
      count,
    );
  }

  // ---------------------------------------------------------------------------
  // Generation
  // ---------------------------------------------------------------------------

  /**
   * Makes a routine from the customer's current answers and saves it as the active one. Reading and choosing happen
   * outside the transaction; saving locks the customer, then checks that nothing the choice was based on has changed.
   */
  async generate(userId: string, input: GenerateRoutineInput, idempotencyKey?: string): Promise<Generated> {
    try {
      const generated = await this.makeRoutine(userId, input, idempotencyKey);
      const { outcome, reasons } = generated.result;
      // A repeated request returns the routine that was already counted.
      this.count('ROUTINE_REQUEST', generated.replayed ? 'REPLAYED' : outcome);
      if (outcome === 'BLOCKED') for (const { code } of reasons) this.count('ROUTINE_BLOCKED', code);
      return generated;
    } catch (error) {
      const why = error instanceof AppError && error.statusCode < 500 ? String((error.details as { reason?: unknown } | undefined)?.reason ?? 'REFUSED') : 'FAILED';
      this.count('ROUTINE_REQUEST', why);
      throw error;
    }
  }

  private async makeRoutine(userId: string, input: GenerateRoutineInput, idempotencyKey?: string): Promise<Generated> {
    const requestHash = hashRequestPayload(input);
    const replay = (record: RoutineRecord) => {
      if (record.requestHash !== requestHash) throw idempotencyKeyConflict('routine');
      return this.generated(userId, record).then((result) => ({ result, created: false, replayed: true }));
    };
    if (idempotencyKey) {
      const earlier = await this.repository.findByKey(userId, idempotencyKey);
      if (earlier) return replay(earlier);
    }

    for (let attempt = 1; ; attempt += 1) {
      const context = await this.profiles.getContext(userId);
      const blocked = blockReasons(context);
      if (!context || blocked.length > 0) return { result: { outcome: 'BLOCKED', reasons: explainAll(blocked), routine: null }, created: false, replayed: false };

      const plan = await this.planner.plan(context, input);
      // An empty routine helps nobody, so it is not saved and the one the customer has stays active.
      if (!plan.assembly.assignments.some((a) => a.product)) {
        return { result: { outcome: 'NO_ELIGIBLE_PRODUCTS', reasons: explainAll(['NO_ELIGIBLE_PRODUCTS']), routine: null }, created: false, replayed: false };
      }
      try {
        const saved = await this.repository.transaction(async (tx) => {
          await lockCustomer(tx, userId);
          const earlier = idempotencyKey && (await this.repository.findByKey(userId, idempotencyKey, tx));
          if (earlier) return { record: earlier, isNew: false };
          const steps = planSteps(plan);
          await this.assertUnchanged(userId, context, plan.template.version, steps, tx);
          const { budget } = context.preferences;
          const record = await this.saveActive(
            userId,
            {
              status: plan.assembly.complete ? 'COMPLETE' : 'PARTIAL',
              profileVersion: context.profileVersion,
              templateVersion: plan.template.version,
              complexity: plan.complexity,
              carePath: context.carePath,
              estimatedCost: plan.assembly.costCents / 100,
              budgetAmount: budget?.amount ?? null,
              currency: STORE_CURRENCY,
              notices: noticesFor(context),
              idempotencyKey: idempotencyKey ?? null,
              requestHash,
            },
            steps,
            context,
            tx,
          );
          return { record, isNew: true };
        });
        if (!saved.isNew) return replay(saved.record);
        return { result: await this.generated(userId, saved.record), created: true, replayed: false };
      } catch (error) {
        if (!(error instanceof PlanOutdated || isRetryable(error))) throw error;
        if (attempt >= MAX_ATTEMPTS) throw AppError.conflict('Something changed while your routine was being made. Please try again.', { reason: 'GENERATION_CONFLICT' });
      }
    }
  }

  private async generated(userId: string, record: RoutineRecord): Promise<GenerationResult> {
    return { outcome: record.status, reasons: [], routine: await this.view(userId, record) };
  }

  /** Under the customer's lock: same answers, same permission, same owned products, same template, same approvals. */
  private async assertUnchanged(userId: string, context: SkinProfileContext, templateVersion: number, steps: StepRow[], tx: Tx): Promise<void> {
    const now = await this.profiles.getContext(userId, tx);
    if (JSON.stringify(now) !== JSON.stringify(context)) throw new PlanOutdated();
    if ((await this.repository.currentTemplate(tx)).version !== templateVersion) throw new PlanOutdated();
    const used = new Map(steps.flatMap((step) => (step.productId ? [[step.productId, step]] : [])));
    const approvals = await this.repository.lockApprovals([...used.keys()], tx);
    for (const [productId, step] of used) if (approvals.get(productId)?.version !== step.intelligenceVersion) throw new PlanOutdated();
    if ((await tx.product.count({ where: { id: { in: [...used.keys()] }, status: 'ACTIVE', deletedAt: null } })) !== used.size) throw new PlanOutdated();
  }

  /** Archives the active routine and stores the new one in its place, keeping the customer's schedule and reminders. */
  private async saveActive(
    userId: string,
    data: Omit<Prisma.RoutineUncheckedCreateInput, 'id' | 'userId' | 'steps'>,
    steps: StepRow[],
    context: SkinProfileContext,
    tx: Tx,
  ): Promise<RoutineRecord> {
    // New routines and swaps together: every one is kept as history.
    const { changesPerDay } = await this.settings.getConfig(tx);
    if ((await this.repository.countSince(userId, new Date(this.now().getTime() - DAY_MS), tx)) >= changesPerDay) {
      throw AppError.tooManyRequests('You have changed your routine many times today. Please try again tomorrow.', { reason: 'ROUTINE_LIMIT', limit: changesPerDay });
    }
    const previous = await this.repository.findActive(userId, tx);
    await this.repository.archiveActive(userId, tx);
    // Days chosen for a limited product stay with that product.
    const days = new Map(previous?.steps.flatMap((s) => (s.productId && s.scheduledDays ? [[`${s.period}|${s.productId}|${s.usageFrequency}|${s.maxUsesPerWeek}`, s.scheduledDays]] : [])));
    const record = await this.repository.create(
      {
        ...data,
        userId,
        name: 'My Skin Routine',
        engineVersion: ENGINE_VERSION,
        activeUserId: userId,
        isActive: true,
        replacedRoutineId: previous?.id ?? null,
        morningTime: previous ? previous.morningTime : context.schedule.morningTime,
        eveningTime: previous ? previous.eveningTime : context.schedule.eveningTime,
        timezone: previous ? previous.timezone : context.schedule.timezone,
        remindersEnabled: previous?.remindersEnabled ?? false,
      },
      steps.map((s) => ({ ...s, scheduledDays: (days.get(`${s.period}|${s.productId}|${s.usageFrequency}|${s.maxUsesPerWeek}`) as Prisma.InputJsonValue | undefined) ?? Prisma.DbNull })),
      tx,
    );
    await this.reminders.schedule(record, this.now(), tx);
    return record;
  }

  // ---------------------------------------------------------------------------
  // Reading
  // ---------------------------------------------------------------------------

  /** The active routine, checked against today's data, and whether a new one could be made. */
  async getCurrent(userId: string) {
    const [record, context] = await Promise.all([this.repository.findActive(userId), this.profiles.getContext(userId)]);
    const blocked = blockReasons(context);
    return { routine: record ? await this.view(userId, record) : null, readiness: { canGenerate: blocked.length === 0, reasons: explainAll(blocked) } };
  }

  async getRoutine(userId: string, id: string): Promise<RoutineView> {
    return this.view(userId, await this.require(userId, id));
  }

  async list(userId: string, { page, limit }: RoutineListQuery) {
    const { items, total } = await this.repository.list(userId, { skip: (page - 1) * limit, take: limit });
    return {
      items: items.map((r) => ({
        id: r.id,
        isActive: r.activeUserId !== null,
        status: r.status,
        createdAt: r.createdAt,
        archivedAt: r.archivedAt,
        complexity: r.complexity,
        stepCount: r.steps.filter((s) => s.status === 'SELECTED').length,
        estimatedCost: r.estimatedCost === null ? null : Number(r.estimatedCost),
        currency: r.currency,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  private async require(userId: string, id: string): Promise<RoutineRecord> {
    const record = await this.repository.findOwned(userId, id);
    if (!record) throw notFound();
    return record;
  }

  /** Compares a routine with the customer's answers and the product data of this moment. */
  private async assess(record: RoutineRecord): Promise<{ assessment: Assessment; context: SkinProfileContext | null; loaded: LoadedProducts; activeSkinTypeIds: string[] }> {
    const context = await this.profiles.getContext(record.userId);
    const [loaded, activeSkinTypeIds, template] = await Promise.all([
      this.planner.load(productIdsOf(record), context?.ownedProducts ?? []),
      this.repository.activeSkinTypeIds(),
      this.repository.currentTemplate(),
    ]);
    const assessment = assessRoutine(record, { context, candidates: loaded.candidates, pairs: loaded.pairs, activeSkinTypeIds, templateVersion: template.version });
    return { assessment, context, loaded, activeSkinTypeIds };
  }

  private async view(userId: string, record: RoutineRecord): Promise<RoutineView> {
    const template = (record.templateVersion !== null && (await this.repository.findTemplate(record.templateVersion))) || (await this.repository.currentTemplate());
    if (record.activeUserId !== userId) {
      const products = await this.repository.findProducts(productIdsOf(record));
      return toRoutineView(record, { products, assessment: null, template: template.config, owned: new Set() });
    }
    const { assessment, context, loaded } = await this.assess(record);
    return toRoutineView(record, { products: loaded.products, assessment, template: template.config, owned: new Set(context?.ownedProducts.map((o) => o.productId)) });
  }

  // ---------------------------------------------------------------------------
  // Alternatives
  // ---------------------------------------------------------------------------

  async getAlternatives(userId: string, id: string, stepId: string) {
    const record = await this.requireActive(userId, id);
    const { options, products } = await this.findAlternatives(record, stepId);
    return {
      items: options.slice(0, MAX_ALTERNATIVES).map(({ scored, similar, costs }) => ({
        product: toProductView(products.get(scored.productId)!),
        isOwned: scored.owned !== null,
        /** Marked as similar by the store. */
        isSimilar: similar,
        reasons: scored.reasons.map((code) => explain(code)),
        frequency: scored.intelligence.state.usageFrequency,
        /** Allowed values of `applyTo`, each with what the products to buy would then cost together. */
        appliesTo: (['SAME_PRODUCT', 'STEP'] as const).flatMap((applyTo) => (costs[applyTo] === null ? [] : [{ applyTo, routineCost: costs[applyTo] / 100 }])),
      })),
    };
  }

  /**
   * Swaps one product after running every check again with the rest of the routine in place. The routine is not edited: a
   * new one replaces it, so history stays as it was.
   */
  async replaceStep(userId: string, id: string, stepId: string, input: ReplaceStepInput): Promise<RoutineView> {
    for (let attempt = 1; ; attempt += 1) {
      const record = await this.requireActive(userId, id);
      if (record.version !== input.expectedVersion) throw stale();
      const { options, context, target, loaded } = await this.findAlternatives(record, stepId);
      const option = options.find((o) => o.scored.productId === input.productId);
      const costCents = option?.costs[input.applyTo] ?? null;
      if (!option || costCents === null) throw AppError.conflict('This product can no longer be used in your routine. Choose another one.', { reason: 'ALTERNATIVE_NOT_AVAILABLE' });

      const replaced = new Set(input.applyTo === 'SAME_PRODUCT' ? sameProductSteps(record, target).map((s) => s.id) : [target.id]);
      const slots = record.steps.map((s) => ({ period: s.period as Period }));
      const chosen = record.steps.map((s): Scored | null => (replaced.has(s.id) ? option.scored : s.productId ? (loaded.scored.get(s.productId) ?? null) : null));
      const steps = record.steps.map((s, i): StepRow => {
        const product = chosen[i];
        const base = { period: s.period, stepOrder: s.stepOrder, stepType: s.stepType, stepCode: s.stepCode, nameAr: s.nameAr, nameEn: s.nameEn, isRequired: s.isRequired };
        return product ? { ...base, ...selectedColumns(product, cautionsFor(i, slots, chosen, loaded.pairs)) } : { ...base, ...gapColumns((s.unavailableReason ?? 'NO_SUITABLE_PRODUCT') as GapReason) };
      });
      try {
        const saved = await this.repository.transaction(async (tx) => {
          await lockCustomer(tx, userId);
          const latest = await this.repository.findActive(userId, tx);
          if (latest?.id !== id || latest.version !== input.expectedVersion) throw stale();
          await this.assertUnchanged(userId, context, (await this.repository.currentTemplate(tx)).version, steps, tx);
          return this.saveActive(
            userId,
            {
              status: steps.every((s) => !s.isRequired || s.productId) ? 'COMPLETE' : 'PARTIAL',
              profileVersion: record.profileVersion,
              templateVersion: record.templateVersion,
              complexity: record.complexity,
              carePath: record.carePath,
              estimatedCost: costCents / 100,
              budgetAmount: record.budgetAmount,
              currency: record.currency,
              notices: (record.notices ?? []) as Prisma.InputJsonValue,
            },
            steps,
            context,
            tx,
          );
        });
        return await this.view(userId, saved);
      } catch (error) {
        if (!(error instanceof PlanOutdated || isRetryable(error))) throw error;
        if (attempt >= MAX_ATTEMPTS) throw AppError.conflict('Something changed while the product was being replaced. Please try again.', { reason: 'GENERATION_CONFLICT' });
      }
    }
  }

  private async requireActive(userId: string, id: string): Promise<RoutineRecord> {
    const record = await this.require(userId, id);
    if (record.activeUserId === null) throw AppError.conflict('This routine is no longer active.', { reason: 'ROUTINE_NOT_ACTIVE' });
    return record;
  }

  /** Products that may take the place of one step while every other step stays. Best first; similar products before others. */
  private async findAlternatives(record: RoutineRecord, stepId: string) {
    const target = record.steps.find((s) => s.id === stepId);
    if (!target) throw AppError.notFound('Routine step not found');
    const { assessment, context, activeSkinTypeIds } = await this.assess(record);
    // Flagged steps are what alternatives are for; a customer nothing may be chosen for gets none.
    if (!context || blockReasons(context).length > 0) throw needsReview();
    if (assessment.reasons.includes('PROFILE_CHANGED')) throw outdated();

    const definition = (await this.repository.listStepDefinitions()).find((d) => d.code === target.stepCode);
    if (!definition?.isActive) return { options: [], context, target, products: new Map(), loaded: { pairs: undefined as never, scored: new Map<string, Scored>() } };
    const ids = [...(await this.planner.candidateIdsFor(definition, context.ownedProducts)), ...productIdsOf(record)];
    const [{ candidates, products, pairs, rules }, similar] = await Promise.all([
      this.planner.load(ids, context.ownedProducts),
      target.productId ? this.repository.similarProductIds(target.productId) : new Set<string>(),
    ]);
    const scored = new Map<string, Scored>();
    for (const [productId, candidate] of candidates) scored.set(productId, scoreCandidate(candidate, context, rules, activeSkinTypeIds));

    const budgetCents = record.budgetAmount === null ? null : Math.round(Number(record.budgetAmount) * 100);
    const twins = sameProductSteps(record, target);
    /** The cost when the product fits these steps and everything else stays; otherwise null. */
    const tryFor = (product: Scored, steps: RoutineRecord['steps']): number | null => {
      const replaced = new Set(steps.map((s) => s.id));
      const rest = record.steps.filter((s) => s.productId && !replaced.has(s.id));
      if (!steps.every((s) => fitsSlot(product, { period: s.period as Period, code: s.stepCode ?? '', required: s.isRequired }))) return null;
      if (steps.length > 1 && !isDaily(product)) return null;
      const cost = new Map(product.owned ? [] : [[product.productId, product.priceCents]]);
      for (const other of rest) {
        const candidate = scored.get(other.productId!);
        // Another product is under review itself: replacing this one would not make the routine usable.
        if (!candidate || (assessment.steps.get(other.id) ?? []).some((r) => r !== 'COMBINATION_NOT_CONFIRMED')) return null;
        if (candidate.productId === product.productId && !isDaily(product)) return null;
        if (!steps.every((s) => isConfirmed(pairs.between(product, candidate, s.period === other.period).effect))) return null;
        if (!candidate.owned) cost.set(candidate.productId, candidate.priceCents);
      }
      for (const [i, a] of rest.entries()) {
        for (const b of rest.slice(i + 1)) {
          if (!isConfirmed(pairs.between(scored.get(a.productId!)!, scored.get(b.productId!)!, a.period === b.period).effect)) return null;
        }
      }
      const total = [...cost.values()].reduce((sum, price) => sum + price, 0);
      return budgetCents !== null && total > budgetCents ? null : total;
    };

    const options = [...new Set(ids)]
      .flatMap((productId) => {
        const product = scored.get(productId);
        if (!product || productId === target.productId || exclusionReasons(product, context, activeSkinTypeIds).length > 0) return [];
        // Replacing only one of two steps leaves both products in the routine, so they must also fit each other.
        const costs = { STEP: tryFor(product, [target]), SAME_PRODUCT: twins.length > 1 ? tryFor(product, twins) : null };
        return costs.STEP === null && costs.SAME_PRODUCT === null ? [] : [{ scored: product, similar: similar.has(productId), costs }];
      })
      .sort((a, b) => Number(b.similar) - Number(a.similar) || byPreference(a.scored, b.scored));
    return { options, context, target, products, loaded: { pairs, scored } };
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /** Times, days and reminders. Nothing is scheduled more often than the approved frequency allows. */
  async updateSchedule(userId: string, id: string, input: ScheduleInput): Promise<RoutineView> {
    const record = await this.requireActive(userId, id);
    const problems: Array<{ path: string; message: string }> = [];
    if (input.remindersEnabled && !input.morningTime && !input.eveningTime) problems.push({ path: 'remindersEnabled', message: 'Choose a morning or evening time first' });
    if (input.remindersEnabled && !input.timezone) problems.push({ path: 'timezone', message: 'A time zone is needed for reminders' });
    input.steps.forEach(({ stepId, days }, index) => {
      const step = record.steps.find((s) => s.id === stepId);
      const message = !step?.productId ? 'This step has no product' : dayProblem(step.usageFrequency, step.maxUsesPerWeek, days);
      if (message) problems.push({ path: `steps.${index}.days`, message });
    });
    if (problems.length > 0) throw AppError.validation(problems, 'Some choices need your attention');
    if (input.remindersEnabled && (await this.assess(record)).assessment.state === 'NEEDS_REVIEW') throw needsReview();

    const saved = await this.repository.transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const { count } = await tx.routine.updateMany({
        where: { id, activeUserId: userId, version: input.expectedVersion },
        data: {
          morningTime: input.morningTime,
          eveningTime: input.eveningTime,
          timezone: input.timezone,
          remindersEnabled: input.remindersEnabled,
          version: { increment: 1 },
          reminderRevision: { increment: 1 },
        },
      });
      if (count === 0) throw stale();
      for (const { stepId, days } of input.steps) {
        await tx.routineStep.update({ where: { id: stepId, routineId: id }, data: { scheduledDays: days.length > 0 ? [...days].sort() : Prisma.DbNull }, select: { id: true } });
      }
      const updated = (await this.repository.findActive(userId, tx))!;
      await this.reminders.schedule(updated, this.now(), tx);
      return updated;
    });
    return this.view(userId, saved);
  }

  /** Makes an earlier routine the active one again, if it still passes every check with today's answers. */
  async activate(userId: string, id: string, expectedVersion: number): Promise<RoutineView> {
    const record = await this.require(userId, id);
    if (record.activeUserId !== null) return this.view(userId, record);
    const { assessment, context } = await this.assess(record);
    if (assessment.state === 'NEEDS_REVIEW') throw needsReview();
    if (!context || assessment.reasons.includes('PROFILE_CHANGED')) throw outdated();
    const steps = record.steps.filter((s) => s.productId);
    const saved = await this.repository.transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const now = await this.profiles.getContext(userId, tx);
      if (JSON.stringify(now) !== JSON.stringify(context)) throw outdated();
      const approvals = await this.repository.lockApprovals([...new Set(steps.map((s) => s.productId!))], tx);
      if (steps.some((s) => approvals.get(s.productId!)?.safetyVersion !== s.safetyVersion)) throw needsReview();
      await this.repository.archiveActive(userId, tx);
      const { count } = await tx.routine.updateMany({
        where: { id, userId, activeUserId: null, version: expectedVersion },
        data: { activeUserId: userId, isActive: true, archivedAt: null, version: { increment: 1 }, reminderRevision: { increment: 1 } },
      });
      if (count === 0) throw stale();
      const updated = (await this.repository.findActive(userId, tx))!;
      await this.reminders.schedule(updated, this.now(), tx);
      return updated;
    });
    return this.view(userId, saved);
  }

  async archive(userId: string, id: string, expectedVersion: number): Promise<RoutineView> {
    await this.repository.transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const record = await this.repository.findOwned(userId, id, tx);
      if (!record) throw notFound();
      if (record.activeUserId === null) return;
      if (record.version !== expectedVersion) throw stale();
      await this.repository.archiveActive(userId, tx);
    });
    return this.getRoutine(userId, id);
  }

  async delete(userId: string, id: string): Promise<{ message: string }> {
    await this.repository.transaction(async (tx) => {
      await lockCustomer(tx, userId);
      const { count } = await tx.routine.deleteMany({ where: { id, userId, engineVersion: { not: null } } });
      if (count === 0) throw notFound();
      await discardReminderJobs(tx, [id]);
    });
    return { message: 'Routine deleted' };
  }

  // ---------------------------------------------------------------------------
  // Cart
  // ---------------------------------------------------------------------------

  /**
   * Puts the chosen products in the cart, once each, after checking the routine again. A product that is already in the
   * cart is left alone, so tapping twice never orders two. Prices and stock are decided by the cart. Each product is added
   * on its own: one that cannot be added is reported and does not stop the others.
   */
  async addToCart(userId: string, id: string, { stepIds, scope, includeOwned }: AddToCartInput) {
    const record = await this.requireActive(userId, id);
    const { assessment, context, loaded } = await this.assess(record);
    if (!context || assessment.state === 'NEEDS_REVIEW') throw needsReview();
    const unknown = stepIds?.filter((stepId) => !record.steps.some((s) => s.id === stepId)) ?? [];
    if (unknown.length > 0) throw AppError.badRequest('Some steps do not belong to this routine', { invalidIds: unknown });

    const owned = new Set(context.ownedProducts.map((o) => o.productId));
    const wanted = new Set(record.steps.filter((s) => s.productId && (stepIds ? stepIds.includes(s.id) : scope === 'ALL' || s.isRequired)).map((s) => s.productId!));
    const inCart = new Set((await this.cart.getCart(userId)).items.map((item) => item.productId));
    type Outcome = 'ADDED' | 'ALREADY_OWNED' | 'ALREADY_IN_CART' | 'OUT_OF_STOCK' | 'UNAVAILABLE';
    const outcomes = new Map<string, Outcome>();
    const lines: Array<{ productId: string; quantity: number }> = [];
    for (const productId of wanted) {
      const product = loaded.products.get(productId);
      if (owned.has(productId) && !includeOwned) outcomes.set(productId, 'ALREADY_OWNED');
      else if (inCart.has(productId)) outcomes.set(productId, 'ALREADY_IN_CART');
      else if (!product || !isAvailable(product)) outcomes.set(productId, 'UNAVAILABLE');
      else lines.push({ productId, quantity: 1 });
    }
    const added = await this.addAbsent(userId, lines);
    for (const { productId } of lines) {
      const outcome = added.outcomes.get(productId);
      if (outcome && outcome.added > 0) this.count('ROUTINE_CART_PRODUCT', 'ADDED');
      outcomes.set(productId, outcome && outcome.added > 0 ? 'ADDED' : outcome?.reason === 'UNAVAILABLE' ? 'UNAVAILABLE' : outcome?.reason === 'OUT_OF_STOCK' ? 'OUT_OF_STOCK' : 'ALREADY_IN_CART');
    }
    return { items: [...outcomes].map(([productId, outcome]) => ({ productId, outcome })), cart: added.cart };
  }

  /** Two first taps at once both try to create the cart or the line; the one that comes second simply looks again. */
  private async addAbsent(userId: string, lines: Array<{ productId: string; quantity: number }>) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.cart.addLines(userId, lines, { onlyIfAbsent: true });
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !isRetryable(error)) throw error;
      }
    }
  }
}

// -----------------------------------------------------------------------------

const productIdsOf = (record: RoutineRecord) => [...new Set(record.steps.flatMap((s) => (s.productId ? [s.productId] : [])))];

const sameProductSteps = (record: RoutineRecord, target: RoutineRecord['steps'][number]) =>
  record.steps.filter((s) => s.id === target.id || (target.productId !== null && s.productId === target.productId && s.stepCode === target.stepCode));

/** What was approved at this moment, copied so that history stays readable. Scores and answers are not stored. */
function selectedColumns(product: Scored, cautions: Caution[]) {
  const { state, version, safetyVersion } = product.intelligence;
  return {
    status: 'SELECTED' as const,
    productId: product.productId,
    isOwned: product.owned !== null,
    reasons: product.reasons satisfies SelectionReason[] as Prisma.InputJsonValue,
    cautions: cautions as unknown as Prisma.InputJsonValue,
    unitPrice: product.priceCents / 100,
    intelligenceVersion: version,
    safetyVersion,
    usageFrequency: state.usageFrequency,
    maxUsesPerWeek: state.maxUsesPerWeek,
    instructionsAr: state.instructionsAr,
    instructionsEn: state.instructionsEn,
    applicationNotesAr: state.applicationNotesAr,
    applicationNotesEn: state.applicationNotesEn,
    warningsAr: state.warningsAr,
    warningsEn: state.warningsEn,
  };
}

const gapColumns = (gap: GapReason) => ({ status: 'UNAVAILABLE' as const, productId: null, unavailableReason: gap });

function planSteps({ assembly }: RoutinePlan): StepRow[] {
  return assembly.assignments.map(({ slot, product, cautions, gap }) => ({
    period: slot.period,
    stepOrder: slot.order,
    stepType: legacyStepType(slot.code),
    stepCode: slot.code,
    nameAr: slot.definition.nameAr,
    nameEn: slot.definition.nameEn,
    isRequired: slot.required,
    ...(product ? selectedColumns(product, cautions) : gapColumns(gap!)),
  }));
}

const LEGACY_STEP_TYPES = ['CLEANSER', 'TONER', 'SERUM', 'MOISTURIZER', 'SUNSCREEN', 'TREATMENT'] as const;
const legacyStepType = (code: string) => LEGACY_STEP_TYPES.find((type) => type === code) ?? 'OTHER';

/** Codes only, so the routine does not repeat the customer's answers. */
function noticesFor(context: SkinProfileContext): NoticeCode[] {
  const { textures, fragrance, productPreference, budget } = context.preferences;
  const stated = [...(textures ?? []), fragrance, productPreference].some((value) => value && value !== 'NO_PREFERENCE');
  return [
    'NOT_MEDICAL_ADVICE',
    ...(context.carePath === 'GENERAL_CARE' ? (['GENERAL_CARE_ONLY'] as const) : []),
    ...(context.skinType.value === null ? (['SKIN_TYPE_UNKNOWN'] as const) : []),
    ...(stated ? (['PREFERENCES_NOT_CHECKED'] as const) : []),
    ...(budget === null ? (['NO_BUDGET_SET'] as const) : []),
  ];
}

/** Two saves met: a deadlock, or two first routines at once. Planning again resolves both. */
const isRetryable = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P2034' || error.code === 'P2002');

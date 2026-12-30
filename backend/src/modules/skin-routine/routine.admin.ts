import { Router, type Request, type RequestHandler } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { requestAudit } from '../admin/admin.utils.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { carePathFor } from '../skin-profile/skin-answers.js';
import type { SkinProfileContext } from '../skin-profile/skin-profile-context.service.js';
import { blockReasons, exclusionReasons, fitsSlot, isConfirmed, isDaily, WEIGHTS, type Candidate } from './routine-engine.js';
import type { RoutinePlanner } from './routine-planner.js';
import { saveRoutineSettingsSchema, type RoutineSettingsService, type SaveRoutineSettingsInput } from './routine-settings.js';
import { findTemplateProblems, resolveSlots, MAX_REQUIRED_STEPS, MAX_STEPS_PER_PERIOD, type RoutineTemplateConfig } from './routine-template.js';
import { explain } from './routine-texts.js';
import { countsOf, MAX_CANDIDATES_PER_STEP, type RoutineRepository } from './routine.repository.js';
import { previewSchema, saveTemplateSchema, templateVersionSchema, type PreviewInput, type SaveTemplateInput, type TemplateVersionParam } from './routine.validation.js';

/** The structure of routines and a trial run with a made-up customer. Holds and reads no customer data. */
export class RoutineAdminService {
  constructor(
    private readonly repository: RoutineRepository,
    private readonly planner: RoutinePlanner,
    private readonly audit: AuditService,
    private readonly settings: RoutineSettingsService,
  ) {}

  getSettings() {
    return this.settings.getState();
  }

  saveSettings(input: SaveRoutineSettingsInput, audit: AuditActorContext) {
    return this.settings.save(input, audit);
  }

  async getState() {
    const [current, steps] = await Promise.all([this.repository.currentTemplate(), this.repository.listStepDefinitions()]);
    return {
      current,
      /** What the dashboard may offer. */
      steps: steps.map(({ id: _id, defaultMorning, defaultEvening, ...step }) => ({ ...step, morning: defaultMorning, evening: defaultEvening })),
      limits: { stepsPerPeriod: MAX_STEPS_PER_PERIOD, requiredSteps: MAX_REQUIRED_STEPS },
      weights: WEIGHTS,
    };
  }

  async listVersions() {
    return { items: await this.repository.listTemplates() };
  }

  async getVersion(version: number) {
    const template = await this.repository.findTemplate(version);
    if (!template) throw AppError.notFound('Template version not found');
    return template;
  }

  /** Every save is a new version. Saved routines keep the version they were made with. */
  async save({ expectedVersion, config, note }: SaveTemplateInput, audit: AuditActorContext) {
    await this.assertValid(config);
    const current = await this.repository.currentTemplate();
    const stale = () => AppError.conflict('This was changed by someone else. Reload it and try again.', { reason: 'STALE_VERSION' });
    if (current.version !== expectedVersion) throw stale();
    const version = expectedVersion + 1;
    try {
      await this.repository.createTemplate(version, config, note ?? null, audit.adminId);
    } catch (error) {
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002') throw stale();
      throw error;
    }
    await this.audit.log({
      ...audit, action: 'ROUTINE_TEMPLATE_SAVED', module: 'PRODUCT_INTELLIGENCE', entityType: 'RoutineTemplate', entityId: null,
      oldValue: { version: current.version, config: current.config as unknown as Prisma.InputJsonValue }, newValue: { version, config: config as unknown as Prisma.InputJsonValue },
    });
    return this.getState();
  }

  /**
   * How far the approved data reaches: which steps have products, for whom, and how many combinations are confirmed. Counts
   * only; it looks at products and rules, never at customers.
   */
  async coverage() {
    const [definitions, skinTypes, counts, template] = await Promise.all([
      this.repository.listStepDefinitions(),
      this.repository.activeSkinTypes(),
      this.repository.countByStep(),
      this.repository.currentTemplate(),
    ]);
    const steps = definitions.filter((definition) => definition.isActive);
    const approved = await this.repository.approvedProductIds(steps.map((step) => step.id));
    const { candidates, pairs } = await this.planner.load(approved.ids, []);
    const eligible = [...candidates.values()].filter(({ intelligence }) => intelligence.reasons.length === 0);
    const inStep = (code: string) => eligible.filter(({ intelligence }) => intelligence.step?.code === code);
    /** Exactly the rule the engine applies to a customer who has this skin type and whose skin rarely reacts. */
    const suits = (candidate: Candidate, skinTypeId: string) =>
      exclusionReasons(candidate, syntheticContext({ ageRange: 'AGE_25_35', skinTypeId, sensitivity: 'LOW', concernIds: [], goalIds: [], allergyIngredientIds: [], complexity: 'BASIC', budget: null }), []).length === 0;

    const core = steps.filter((step) => step.isCore).map(({ code }) => inStep(code).filter(isDaily).slice(0, MAX_PAIR_PRODUCTS));
    const combinations = { checked: 0, confirmed: 0, withWarning: 0, blocked: 0, noRule: 0 };
    core.forEach((list, index) => {
      for (const other of core.slice(index + 1)) {
        for (const a of list) for (const b of other) {
          const { effect } = pairs.between(a, b, true);
          combinations.checked += 1;
          if (isConfirmed(effect)) combinations[effect === 'WARN' ? 'withWarning' : 'confirmed'] += 1;
          else combinations[effect === 'BLOCK' ? 'blocked' : 'noRule'] += 1;
        }
      }
    });

    const stepRows = steps.map((step) => {
      const products = inStep(step.code);
      return {
        code: step.code, nameEn: step.nameEn, nameAr: step.nameAr, isCore: step.isCore,
        /** All products of the step, and what keeps the others from being ready. One product can have several reasons. */
        ...countsOf(counts, step.id),
        ready: products.length,
        morning: products.filter(({ intelligence }) => intelligence.state.useMorning === true).length,
        evening: products.filter(({ intelligence }) => intelligence.state.useEvening === true).length,
        readyInStock: products.filter((product) => product.inStock).length,
        sensitiveSkin: products.filter(({ intelligence }) => intelligence.state.sensitiveSkin === 'SUITABLE').length,
        generalCare: products.filter(({ intelligence }) => intelligence.state.generalCare === 'SUITABLE').length,
        skinTypes: skinTypes.map(({ id }) => ({ id, ready: products.filter((product) => suits(product, id)).length })),
      };
    });
    return {
      templateVersion: template.version,
      /** What the current structure asks for, and the required steps no approved product in stock can fill. */
      structures: ([['BASIC', 'STANDARD'], ['COMPLETE', 'STANDARD'], ['BASIC', 'GENERAL_CARE']] as const).map(([complexity, carePath]) => {
        const slots = resolveSlots(template.config, definitions, complexity, carePath).map((slot) => ({
          period: slot.period, code: slot.code, required: slot.required,
          ready: eligible.filter((product) => product.inStock && fitsSlot(product, slot) && (carePath === 'STANDARD' || product.intelligence.state.generalCare === 'SUITABLE')).length,
        }));
        return { complexity, carePath, slots, gaps: slots.filter((slot) => slot.required && slot.ready === 0).map(({ period, code }) => ({ period, code })) };
      }),
      steps: stepRows,
      skinTypes: skinTypes.map((type) => ({
        ...type,
        /** Core steps without a single product in stock for this skin type: a customer would get a partly empty routine. */
        missingCoreSteps: stepRows.filter((step) => step.isCore && !inStep(step.code).some((product) => isDaily(product) && suits(product, type.id))).map((step) => step.code),
      })),
      combinations,
      truncated: approved.truncated || core.some((list) => list.length === MAX_PAIR_PRODUCTS),
    };
  }

  /** Runs the real engine for a made-up customer and explains every decision, including why products were left out. */
  async preview({ config, profile }: PreviewInput) {
    if (config) await this.assertValid(config);
    const context = syntheticContext(profile);
    // The same refusal a customer gets, before any product is looked at.
    const blocked = blockReasons(context);
    const about = { synthetic: true as const, limits: { candidatesPerStep: MAX_CANDIDATES_PER_STEP }, blockedBy: blocked.map((code) => explain(code)) };
    if (blocked.length > 0) {
      return {
        ...about, outcome: 'BLOCKED' as const, templateVersion: config ? null : (await this.repository.currentTemplate()).version,
        complexity: profile.complexity, carePath: context.carePath, estimatedCost: 0, currency: STORE_CURRENCY, truncated: false, steps: [],
      };
    }
    const plan = await this.planner.plan(context, { useOwnedProducts: false, ...(config && { template: config }) });
    const { assembly, considered, products, slots } = plan;
    const ref = (productId: string) => {
      const product = products.get(productId)!;
      return { id: productId, name: product.name, nameAr: product.nameAr, nameEn: product.nameEn, sku: product.sku };
    };
    return {
      ...about,
      outcome: assembly.assignments.some((a) => a.product) ? (assembly.complete ? ('COMPLETE' as const) : ('PARTIAL' as const)) : ('NO_ELIGIBLE_PRODUCTS' as const),
      templateVersion: config ? null : plan.template.version,
      complexity: plan.complexity,
      carePath: carePathFor(profile.ageRange),
      estimatedCost: assembly.costCents / 100,
      currency: STORE_CURRENCY,
      truncated: plan.truncated,
      steps: slots.map((slot, index) => {
        const assignment = assembly.assignments.find((a) => a.slot === slot);
        const list = considered[index]!;
        return {
          period: slot.period,
          code: slot.code,
          nameEn: slot.definition.nameEn,
          nameAr: slot.definition.nameAr,
          isRequired: slot.required,
          selected: assignment?.product ? { product: ref(assignment.product.productId), reasons: assignment.product.reasons.map(explain), cautions: assignment.cautions } : null,
          /** Null for an optional step that no product was needed for. */
          gap: assignment?.gap ? explain(assignment.gap) : null,
          candidates: list
            .flatMap(({ scored }) => (scored ? [scored] : []))
            .sort((a, b) => b.score - a.score || (a.productId < b.productId ? -1 : 1))
            .slice(0, 20)
            .map(({ productId, score, signals }) => ({ product: ref(productId), score, signals })),
          excluded: list.filter((c) => c.excluded.length > 0).slice(0, 20).map(({ candidate, excluded }) => ({ product: ref(candidate.productId), reasons: excluded })),
        };
      }),
    };
  }

  private async assertValid(config: RoutineTemplateConfig) {
    const problems = findTemplateProblems(config, await this.repository.listStepDefinitions());
    if (problems.length > 0) throw AppError.validation(problems, [...new Set(problems.map((p) => p.message))].join('. '));
  }
}

/** Core products per step whose combinations are counted; more would make the page slow without saying more. */
const MAX_PAIR_PRODUCTS = 40;

type SyntheticProfile = Omit<PreviewInput['profile'], 'allergiesUnknown' | 'personalization'> & Partial<Pick<PreviewInput['profile'], 'allergiesUnknown' | 'personalization'>>;

export function syntheticContext(profile: SyntheticProfile): SkinProfileContext {
  const { allergiesUnknown = false, personalization: status = 'GRANTED' } = profile;
  const label = (id: string) => ({ id, code: '', name: '', nameEn: '', nameAr: '' });
  const list = (ids: string[]) => ({ status: ids.length > 0 ? ('SELECTED' as const) : ('NONE' as const), values: ids.map(label) });
  const unknown = { status: 'UNKNOWN' as const, value: null };
  return {
    profileVersion: 0,
    questionnaireVersion: null,
    missing: [],
    personalization: { status, allowed: status === 'GRANTED', neverAsked: false },
    ageRange: profile.ageRange,
    carePath: carePathFor(profile.ageRange),
    skinType: profile.skinTypeId ? { status: 'SELECTED', value: label(profile.skinTypeId) } : unknown,
    sensitivity: profile.sensitivity === 'NOT_SURE' ? unknown : { status: 'SELECTED', value: profile.sensitivity },
    concerns: list(profile.concernIds),
    goals: list(profile.goalIds),
    allergies: { status: allergiesUnknown ? 'UNKNOWN' : profile.allergyIngredientIds.length > 0 ? 'SELECTED' : 'NONE', ingredientIds: profile.allergyIngredientIds, hasUnlisted: false, blocksAutomaticSelection: allergiesUnknown },
    preferences: {
      currentRoutine: null, routineComplexity: profile.complexity, textures: null, fragrance: null, productPreference: null,
      budget: profile.budget === null ? null : { amount: profile.budget, currency: STORE_CURRENCY },
    },
    schedule: { morningTime: null, eveningTime: null, timezone: null },
    ownedProducts: [],
  };
}

/**
 * Mounted under the admin router, which already enforces authentication and the admin roles. Changing the template puts
 * it into force for every customer, so it needs its own permission, or the one for approving product data.
 */
export function createRoutineAdminRoutes(service: RoutineAdminService, permit: PermissionGuard): Router {
  const router = Router();
  const view = permit(PermissionCode.PRODUCTS_VIEW);
  const publish = permit([PermissionCode.ROUTINE_TEMPLATE_PUBLISH, PermissionCode.PRODUCT_INTELLIGENCE_APPROVE]);
  const handle = (message: string, work: (req: Request, audit: AuditActorContext) => Promise<unknown>): RequestHandler => async (req, res) => {
    sendSuccess(res, await work(req, requestAudit(req)), message);
  };

  router.get('/settings', permit([PermissionCode.SETTINGS_VIEW, PermissionCode.SETTINGS_UPDATE]), handle('Settings retrieved successfully', () => service.getSettings()));
  router.put('/settings', permit(PermissionCode.SETTINGS_UPDATE), validate({ body: saveRoutineSettingsSchema }),
    handle('Settings saved', (req, audit) => service.saveSettings(getValidated<SaveRoutineSettingsInput>(req, 'body'), audit)));
  router.get('/coverage', view, handle('Coverage retrieved successfully', () => service.coverage()));
  router.get('/template', view, handle('Template retrieved successfully', () => service.getState()));
  router.get('/template/versions', view, handle('Versions retrieved successfully', () => service.listVersions()));
  router.get('/template/versions/:version', view, validate({ params: templateVersionSchema }),
    handle('Version retrieved successfully', (req) => service.getVersion(getValidated<TemplateVersionParam>(req, 'params').version)));
  router.put('/template', publish, validate({ body: saveTemplateSchema }), handle('Template saved', (req, audit) => service.save(getValidated<SaveTemplateInput>(req, 'body'), audit)));
  router.post('/preview', view, validate({ body: previewSchema }), handle('Preview created', (req) => service.preview(getValidated<PreviewInput>(req, 'body'))));
  return router;
}

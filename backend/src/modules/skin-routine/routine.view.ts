import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type { BlockReason, Caution, GapReason, SelectionReason } from './routine-engine.js';
import { priceCentsOf, sellableStock } from './routine-planner.js';
import { PERIODS, periodOf, type RoutineTemplateConfig } from './routine-template.js';
import { explain, type NoticeCode } from './routine-texts.js';
import type { Assessment } from './routine-validity.js';
import type { RoutineProduct, RoutineRecord } from './routine.repository.js';

export const isAvailable = (product: RoutineProduct) => product.status === 'ACTIVE' && product.deletedAt === null;

export function toProductView(product: RoutineProduct) {
  const pricing = resolveProductPricing(product);
  const available = isAvailable(product);
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    nameAr: product.nameAr,
    nameEn: product.nameEn,
    brand: product.brand?.name ?? null,
    imageUrl: product.images[0]?.url ?? null,
    sizeValue: product.sizeValue === null ? null : Number(product.sizeValue),
    sizeUnit: product.sizeUnit,
    price: pricing.price,
    compareAtPrice: pricing.compareAtPrice,
    currency: product.currency,
    availability: !available ? ('NOT_SOLD' as const) : sellableStock(product) > 0 ? ('IN_STOCK' as const) : ('OUT_OF_STOCK' as const),
  };
}

/** What the customer sees. `assessment` is null for a routine that is not active: history is shown, never re-approved. */
export function toRoutineView(
  record: RoutineRecord,
  context: { products: ReadonlyMap<string, RoutineProduct>; assessment: Assessment | null; template: RoutineTemplateConfig; owned: ReadonlySet<string> },
) {
  const { products, assessment, template, owned } = context;
  const blocked = assessment?.state === 'NEEDS_REVIEW' && assessment.steps.size === 0;

  const steps = record.steps.map((step) => {
    const product = step.productId ? products.get(step.productId) : undefined;
    const review = assessment?.steps.get(step.id) ?? [];
    const isOwned = assessment ? step.productId !== null && owned.has(step.productId) : step.isOwned;
    const usable = assessment !== null && !blocked && review.length === 0;
    return {
      period: step.period,
      view: {
        id: step.id,
        order: step.stepOrder,
        code: step.stepCode ?? step.stepType,
        nameEn: step.nameEn,
        nameAr: step.nameAr,
        isRequired: step.isRequired,
        status: step.status,
        unavailable: step.unavailableReason ? explain(step.unavailableReason as GapReason) : null,
        product: product ? toProductView(product) : null,
        isOwned,
        reasons: ((step.reasons ?? []) as SelectionReason[]).map(explain),
        /** Why this product must not be used until it was checked again. Empty when every check passes. */
        review: review.map(explain),
        usage: step.productId
          ? {
              /** CURRENT: approved now. HISTORICAL: what was approved back then. WITHDRAWN: hidden, because it is no longer approved. */
              status: assessment === null ? ('HISTORICAL' as const) : usable ? ('CURRENT' as const) : ('WITHDRAWN' as const),
              frequency: step.usageFrequency,
              maxUsesPerWeek: step.maxUsesPerWeek,
              instructionsEn: assessment === null || usable ? step.instructionsEn : null,
              instructionsAr: assessment === null || usable ? step.instructionsAr : null,
              notesEn: assessment === null || usable ? step.applicationNotesEn : null,
              notesAr: assessment === null || usable ? step.applicationNotesAr : null,
              // A warning stays visible whatever happened to the approval.
              warningsEn: step.warningsEn,
              warningsAr: step.warningsAr,
              cautions: ((step.cautions ?? []) as unknown as Caution[]).map(({ code, textEn, textAr }) => ({ code, textEn, textAr })),
            }
          : null,
        scheduledDays: (step.scheduledDays ?? null) as number[] | null,
        /** Days are chosen by the customer, never for them. */
        canChooseDays: step.usageFrequency === 'EVERY_OTHER_DAY' || step.usageFrequency === 'WEEKLY_LIMIT',
      },
    };
  });

  const toBuy = new Map(record.steps.flatMap((s) => (s.productId && !owned.has(s.productId) && products.has(s.productId) ? [[s.productId, priceCentsOf(products.get(s.productId)!)]] : [])));
  return {
    id: record.id,
    /** Send back as `expectedVersion`. */
    version: record.version,
    isActive: record.activeUserId !== null,
    status: record.status,
    state: { status: assessment ? assessment.state : ('ARCHIVED' as const), reasons: (assessment?.reasons ?? []).map(explain) },
    createdAt: record.createdAt,
    archivedAt: record.archivedAt,
    replacedRoutineId: record.replacedRoutineId,
    basedOn: { profileVersion: record.profileVersion, templateVersion: record.templateVersion, engine: record.engineVersion },
    complexity: record.complexity,
    carePath: record.carePath,
    notices: ((record.notices ?? []) as NoticeCode[]).map(explain),
    cost: {
      currency: record.currency,
      /** Products to buy, once each, when the routine was made. */
      estimated: record.estimatedCost === null ? null : Number(record.estimatedCost),
      /** The same at today's prices. The cart decides what is charged. */
      current: assessment ? [...toBuy.values()].reduce((sum, value) => sum + value, 0) / 100 : null,
      budget: record.budgetAmount === null ? null : Number(record.budgetAmount),
      limitedByBudget: record.steps.some((s) => s.unavailableReason === 'BUDGET_LIMIT'),
    },
    schedule: { morningTime: record.morningTime, eveningTime: record.eveningTime, timezone: record.timezone, remindersEnabled: record.remindersEnabled },
    periods: PERIODS.map((period) => {
      const { titleEn, titleAr, descriptionEn, descriptionAr } = periodOf(template, period);
      return { period, titleEn, titleAr, descriptionEn, descriptionAr, steps: steps.filter((s) => s.period === period).map((s) => s.view) };
    }),
  };
}
export type RoutineView = ReturnType<typeof toRoutineView>;

export type GenerationOutcome = 'COMPLETE' | 'PARTIAL' | 'BLOCKED' | 'NO_ELIGIBLE_PRODUCTS';
export const explainAll = (codes: ReadonlyArray<BlockReason | 'NO_ELIGIBLE_PRODUCTS'>) => codes.map(explain);

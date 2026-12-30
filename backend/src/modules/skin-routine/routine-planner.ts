import { resolveProductPricing } from '../../common/utils/product-pricing.js';
import type { RoutineComplexity } from '../../generated/prisma/enums.js';
import type { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import type { ActiveRule } from '../product-intelligence/product-intelligence.types.js';
import type { SkinProfileContext } from '../skin-profile/skin-profile-context.service.js';
import {
  assembleRoutine,
  emptyStepReason,
  exclusionReasons,
  fitsSlot,
  PairRules,
  scoreCandidate,
  type Assembly,
  type Candidate,
  type ExclusionReason,
  type Scored,
} from './routine-engine.js';
import { effectiveComplexity, resolveSlots, type RoutineSlot, type RoutineTemplateConfig, type StepDefinition } from './routine-template.js';
import type { RoutineProduct, RoutineRepository } from './routine.repository.js';

export interface LoadedProducts {
  candidates: Map<string, Candidate>;
  products: Map<string, RoutineProduct>;
  pairs: PairRules;
  rules: ActiveRule[];
}

export interface RoutinePlan {
  template: { version: number; config: RoutineTemplateConfig };
  complexity: RoutineComplexity;
  slots: RoutineSlot[];
  /** Per slot, every product considered for it and why it was removed, if it was. */
  considered: Array<Array<{ candidate: Candidate; excluded: ExclusionReason[]; scored: Scored | null }>>;
  assembly: Assembly;
  products: Map<string, RoutineProduct>;
  /** True when a step has more approved products than one generation looks at. */
  truncated: boolean;
}

export const sellableStock = (product: Pick<RoutineProduct, 'inventory'>) =>
  Math.max(0, (product.inventory?.erpAvailable ?? 0) - (product.inventory?.reservedQuantity ?? 0));

/** The price the cart would charge now, by the one pricing rule of the store. */
export const priceCentsOf = (product: RoutineProduct) => Math.round(resolveProductPricing(product).price * 100);

/** Reads what the engine needs and runs it. Used for customers and for the administrators' preview; stores nothing. */
export class RoutinePlanner {
  constructor(
    private readonly repository: RoutineRepository,
    private readonly intelligence: ProductIntelligenceService,
  ) {}

  async load(productIds: string[], owned: SkinProfileContext['ownedProducts']): Promise<LoadedProducts> {
    const [{ products: intelligence, rules }, products] = await Promise.all([
      this.intelligence.loadRoutineIntelligence(productIds),
      this.repository.findProducts(productIds),
    ]);
    const usage = new Map(owned.map((o) => [o.productId, o.usage]));
    const candidates = new Map<string, Candidate>();
    for (const [productId, product] of products) {
      const data = intelligence.get(productId);
      if (data) candidates.set(productId, { productId, intelligence: data, priceCents: priceCentsOf(product), inStock: sellableStock(product) > 0, owned: usage.get(productId) ?? null });
    }
    return { candidates, products, pairs: new PairRules(rules), rules };
  }

  async plan(context: SkinProfileContext, options: { useOwnedProducts: boolean; template?: RoutineTemplateConfig }): Promise<RoutinePlan> {
    const [current, definitions, activeSkinTypeIds] = await Promise.all([
      this.repository.currentTemplate(),
      this.repository.listStepDefinitions(),
      this.repository.activeSkinTypeIds(),
    ]);
    const template = { version: current.version, config: options.template ?? current.config };
    const complexity = effectiveComplexity(context.preferences.routineComplexity, context.carePath);
    const slots = resolveSlots(template.config, definitions, complexity, context.carePath);
    const owned = options.useOwnedProducts ? context.ownedProducts : [];

    const approved = await this.repository.approvedProductIds([...new Set(slots.map((slot) => slot.definition.id))]);
    const { candidates, products, pairs, rules } = await this.load([...approved.ids, ...owned.map((o) => o.productId)], owned);
    const all = [...candidates.values()];

    const considered = slots.map((slot) =>
      all
        .filter((candidate) => fitsSlot(candidate, slot))
        .map((candidate) => {
          const excluded = exclusionReasons(candidate, context, activeSkinTypeIds);
          return { candidate, excluded, scored: excluded.length === 0 ? scoreCandidate(candidate, context, rules, activeSkinTypeIds) : null };
        }),
    );
    const { budget } = context.preferences;
    const assembly = assembleRoutine(
      slots,
      considered.map((list) => list.flatMap((c) => (c.scored ? [c.scored] : []))),
      pairs,
      budget ? Math.round(budget.amount * 100) : null,
      considered.map((list) => emptyStepReason(list.map((c) => c.excluded))),
    );
    return { template, complexity, slots, considered, assembly, products, truncated: approved.truncated };
  }

  /** Every approved product for one step, plus the ones the customer owns. */
  async candidateIdsFor(definition: StepDefinition, owned: SkinProfileContext['ownedProducts']): Promise<string[]> {
    return [...(await this.repository.approvedProductIds([definition.id])).ids, ...owned.map((o) => o.productId)];
  }
}

import type { OwnedProductUsage } from '../../generated/prisma/enums.js';
import { productContains, resolvePair } from '../product-intelligence/product-intelligence.rules.js';
import type { ActiveRule, CompatibilityOutcome, RoutineIneligibilityReason, RoutineIntelligence } from '../product-intelligence/product-intelligence.types.js';
import type { SkinProfileContext } from '../skin-profile/skin-profile-context.service.js';
import type { Period, RoutineSlot } from './routine-template.js';

/**
 * The routine engine: pure functions without database, clock or randomness, so identical input always gives an identical
 * routine. Three stages that never mix:
 *   1. hard filters   - remove a product; nothing can bring it back
 *   2. scoring        - orders what is left
 *   3. assembly       - picks a combination in which every pair is covered by an approved rule and the budget holds
 */
export const ENGINE_VERSION = 'rules-v1';

/** Proposed by the owner for evaluation. A signal without verified data adds nothing and its weight goes to nobody. */
export const WEIGHTS = { skinType: 30, concerns: 25, ingredients: 20, preferences: 10, budget: 10, priority: 5 } as const;
export type Signal = keyof typeof WEIGHTS;
export const MAX_ADMIN_PRIORITY = 100;

export interface Candidate {
  productId: string;
  intelligence: RoutineIntelligence;
  priceCents: number;
  inStock: boolean;
  owned: OwnedProductUsage | null;
}

export type ExclusionReason =
  | 'PRODUCT_UNAVAILABLE'
  | 'PRODUCT_NOT_FOR_ROUTINES'
  | 'PRODUCT_DATA_INCOMPLETE'
  | 'PRODUCT_NOT_APPROVED'
  | 'PRODUCT_APPROVAL_OUTDATED'
  | 'CONTAINS_DECLARED_ALLERGEN'
  | 'SKIN_TYPE_NOT_SUITABLE'
  | 'NOT_FOR_SENSITIVE_SKIN'
  | 'GENERAL_CARE_NOT_CONFIRMED'
  | 'OUT_OF_STOCK';

const PRODUCT_REASONS: Record<RoutineIneligibilityReason, ExclusionReason> = {
  PRODUCT_NOT_FOUND: 'PRODUCT_UNAVAILABLE',
  PRODUCT_INACTIVE: 'PRODUCT_UNAVAILABLE',
  NOT_CLASSIFIED: 'PRODUCT_DATA_INCOMPLETE',
  NOT_FACE_SKINCARE: 'PRODUCT_NOT_FOR_ROUTINES',
  ROUTINE_DISABLED: 'PRODUCT_NOT_FOR_ROUTINES',
  METADATA_INCOMPLETE: 'PRODUCT_DATA_INCOMPLETE',
  INVALID_USAGE_CONFIGURATION: 'PRODUCT_DATA_INCOMPLETE',
  STEP_INACTIVE: 'PRODUCT_NOT_FOR_ROUTINES',
  NOT_APPROVED: 'PRODUCT_NOT_APPROVED',
  APPROVAL_STALE: 'PRODUCT_APPROVAL_OUTDATED',
  BLOCKED_FOR_ALL_SKIN_TYPES: 'SKIN_TYPE_NOT_SUITABLE',
};

// ---------------------------------------------------------------------------
// 1. Hard filters
// ---------------------------------------------------------------------------

export type BlockReason =
  | 'NO_PROFILE'
  | 'PERSONALIZATION_NOT_ALLOWED'
  | 'PROFILE_INCOMPLETE'
  | 'ALLERGY_INFORMATION_INSUFFICIENT';

/** Why nothing may be chosen for this customer at all. Empty when a routine may be generated. */
export function blockReasons(context: SkinProfileContext | null): BlockReason[] {
  if (!context) return ['NO_PROFILE'];
  // Without permission the answers are not looked at any further.
  if (!context.personalization.allowed) return ['PERSONALIZATION_NOT_ALLOWED'];
  const reasons: BlockReason[] = [];
  if (context.missing.length > 0) reasons.push('PROFILE_INCOMPLETE');
  if (context.allergies.blocksAutomaticSelection) reasons.push('ALLERGY_INFORMATION_INSUFFICIENT');
  return reasons;
}

/**
 * Every reason this product may not be chosen for this customer. `activeSkinTypeIds` is needed because a customer who
 * does not know their skin type only gets products approved for every one of them.
 */
export function exclusionReasons(candidate: Candidate, context: SkinProfileContext, activeSkinTypeIds: readonly string[]): ExclusionReason[] {
  const { intelligence } = candidate;
  const { state } = intelligence;
  const reasons = new Set<ExclusionReason>(intelligence.reasons.map((reason) => PRODUCT_REASONS[reason]));

  // "May contain" counts as containing. The ingredient list is complete: otherwise the product is not eligible at all.
  const declared = new Set(context.allergies.ingredientIds);
  if (state.ingredients.some((i) => declared.has(i.ingredientId)) || state.allergens.some((a) => declared.has(a.ingredientId))) {
    reasons.add('CONTAINS_DECLARED_ALLERGEN');
  }

  const suitable = (id: string) => state.skinTypeIds.includes(id) && !intelligence.blockedSkinTypeIds.includes(id);
  const skinTypeOk = context.skinType.value ? suitable(context.skinType.value.id) : activeSkinTypeIds.length > 0 && activeSkinTypeIds.every(suitable);
  if (!skinTypeOk) reasons.add('SKIN_TYPE_NOT_SUITABLE');

  // Only a customer who said their skin rarely reacts may get a product that is not suitable for sensitive skin.
  if (state.sensitiveSkin !== 'SUITABLE' && context.sensitivity.value !== 'LOW') reasons.add('NOT_FOR_SENSITIVE_SKIN');
  if (context.carePath === 'GENERAL_CARE' && state.generalCare !== 'SUITABLE') reasons.add('GENERAL_CARE_NOT_CONFIRMED');
  if (!candidate.owned && !candidate.inStock) reasons.add('OUT_OF_STOCK');
  return [...reasons];
}

/** A product that may be used every day. Others are limited to one step, so a routine never doubles their use. */
export const isDaily = ({ intelligence }: Candidate) => intelligence.state.usageFrequency === 'DAILY';

/** Whether the approved data allows the product in this step. A step that must be done daily needs a daily product. */
export function fitsSlot(candidate: Candidate, slot: Pick<RoutineSlot, 'period' | 'code' | 'required'>): boolean {
  const { state, step } = candidate.intelligence;
  return step?.code === slot.code && (slot.period === 'MORNING' ? state.useMorning : state.useEvening) === true && (!slot.required || isDaily(candidate));
}

// ---------------------------------------------------------------------------
// 2. Scoring
// ---------------------------------------------------------------------------

export type SelectionReason =
  | 'MATCHES_SKIN_TYPE'
  | 'SUITS_ALL_SKIN_TYPES'
  | 'SUITS_SENSITIVE_SKIN'
  | 'SUPPORTS_CONCERN'
  | 'SUPPORTS_GOAL'
  | 'GENERAL_CARE'
  | 'ALREADY_OWNED';

export interface Caution {
  code: 'SKIN_TYPE' | 'COMBINATION';
  ruleId: string;
  textEn: string;
  textAr: string | null;
}

export interface Scored extends Candidate {
  /** 0-100. Internal: never shown to customers, because it says nothing about effectiveness. */
  score: number;
  /** Null: no verified data for this customer or product, so it added nothing. */
  signals: Record<Signal, number | null>;
  reasons: SelectionReason[];
  cautions: Caution[];
}

const MANY_CONCERNS = 4;

export function scoreCandidate(candidate: Candidate, context: SkinProfileContext, rules: readonly ActiveRule[], activeSkinTypeIds: readonly string[]): Scored {
  const { state, composition } = candidate.intelligence;
  const skinTypeId = context.skinType.value?.id ?? null;
  const skinTypeRules = rules.filter((rule) => rule.scope === 'SKIN_TYPE' && (skinTypeId === null || rule.skinTypeId === skinTypeId) && productContains(composition, rule.left));
  const concerns = context.concerns.values.filter((c) => state.skinConcernIds.includes(c.id)).length;
  const goals = context.goals.values.filter((g) => state.beautyGoalIds.includes(g.id)).length;
  const budgetCents = context.preferences.budget ? Math.round(context.preferences.budget.amount * 100) : null;

  const signals: Scored['signals'] = {
    // A product for a few skin types says more than one tagged for all of them.
    skinType: skinTypeId === null ? null : state.skinTypeIds.length <= 2 ? 1 : state.skinTypeIds.length < activeSkinTypeIds.length ? 0.8 : 0.6,
    concerns: context.concerns.values.length === 0 ? null : (concerns / context.concerns.values.length) * (state.skinConcernIds.length > MANY_CONCERNS ? 0.9 : 1),
    // Only an approved rule between an ingredient and the customer's own skin type counts as verified.
    ingredients: skinTypeId === null || skinTypeRules.length === 0 ? null : skinTypeRules.every((rule) => rule.effect === 'ALLOW') ? 1 : 0,
    preferences: context.goals.values.length === 0 ? null : goals / context.goals.values.length,
    budget: budgetCents === null ? null : candidate.owned ? 1 : budgetCents === 0 ? 0 : Math.max(0, 1 - candidate.priceCents / budgetCents),
    priority: Math.min(Math.max(state.adminPriority, 0), MAX_ADMIN_PRIORITY) / MAX_ADMIN_PRIORITY,
  };
  const score = (Object.keys(WEIGHTS) as Signal[]).reduce((sum, signal) => sum + WEIGHTS[signal] * (signals[signal] ?? 0), 0);

  const reasons: SelectionReason[] = [skinTypeId === null ? 'SUITS_ALL_SKIN_TYPES' : 'MATCHES_SKIN_TYPE'];
  if (context.sensitivity.status === 'SELECTED' && context.sensitivity.value !== 'LOW') reasons.push('SUITS_SENSITIVE_SKIN');
  if (concerns > 0) reasons.push('SUPPORTS_CONCERN');
  if (goals > 0) reasons.push('SUPPORTS_GOAL');
  if (context.carePath === 'GENERAL_CARE') reasons.push('GENERAL_CARE');
  if (candidate.owned) reasons.push('ALREADY_OWNED');

  return {
    ...candidate,
    score: Math.round(score * 100) / 100,
    signals,
    reasons,
    cautions: skinTypeRules.filter((rule) => rule.effect === 'WARN').map((rule) => toCaution('SKIN_TYPE', rule)),
  };
}

const toCaution = (code: Caution['code'], rule: ActiveRule): Caution => ({ code, ruleId: rule.id, textEn: rule.reasonEn, textAr: rule.reasonAr });

const inUse = (c: Candidate) => c.owned === 'IN_USE';

/** Best first. Ends with the id, so the order never depends on how the products were loaded. */
export const byPreference = (a: Scored, b: Scored): number =>
  a.cautions.length - b.cautions.length ||
  Number(inUse(b)) - Number(inUse(a)) ||
  b.score - a.score ||
  a.priceCents - b.priceCents ||
  (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0);

// ---------------------------------------------------------------------------
// 3. Assembly
// ---------------------------------------------------------------------------

export interface PairResult {
  effect: CompatibilityOutcome;
  ruleIds: string[];
}

/** Approved rules between two products, used in the same half of the day or only in different ones. Symmetric. */
export class PairRules {
  private readonly cache = new Map<string, PairResult>();
  constructor(private readonly rules: readonly ActiveRule[]) {}

  between(a: Candidate, b: Candidate, samePeriod: boolean): PairResult {
    if (a.productId === b.productId) return { effect: 'ALLOW', ruleIds: [] };
    const key = `${a.productId < b.productId ? `${a.productId}|${b.productId}` : `${b.productId}|${a.productId}`}|${samePeriod}`;
    let result = this.cache.get(key);
    if (!result) {
      const pair = resolvePair(a.intelligence.composition, b.intelligence.composition, this.rules);
      // Products allowed side by side are also fine half a day apart. The reverse says nothing.
      const apart = pair.sameRoutine !== 'UNKNOWN' ? pair.sameRoutine : pair.samePeriod === 'BLOCK' ? 'UNKNOWN' : pair.samePeriod;
      result = { effect: samePeriod ? pair.samePeriod : apart, ruleIds: pair.ruleIds };
      this.cache.set(key, result);
    }
    return result;
  }

  cautionsBetween(a: Candidate, b: Candidate, samePeriod: boolean): Caution[] {
    const { effect, ruleIds } = this.between(a, b, samePeriod);
    return effect === 'WARN' ? this.rules.filter((r) => r.effect === 'WARN' && ruleIds.includes(r.id)).map((r) => toCaution('COMBINATION', r)) : [];
  }
}

/** A pair without an approved rule is not used together: unknown is never treated as compatible. */
export const isConfirmed = (effect: CompatibilityOutcome) => effect === 'ALLOW' || effect === 'WARN';

export type GapReason =
  | 'NO_APPROVED_PRODUCT'
  | 'NO_SUITABLE_PRODUCT'
  | 'GENERAL_CARE_RESTRICTION'
  | 'OUT_OF_STOCK'
  | 'PRODUCTS_NOT_COMPATIBLE'
  | 'COMPATIBILITY_NOT_CONFIRMED'
  | 'BUDGET_LIMIT';

export interface Assignment {
  slot: RoutineSlot;
  product: Scored | null;
  cautions: Caution[];
  gap: GapReason | null;
}

export interface Assembly {
  assignments: Assignment[];
  /** Products to buy, once each. */
  costCents: number;
  complete: boolean;
  /** False when the search stopped at its limit; the result is then valid but possibly not the best one. */
  exhaustive: boolean;
}

export const SEARCH = { bestPerStep: 5, cheapestPerStep: 2, ownedPerStep: 3, connectedPerStep: 3, maxNodes: 200_000 } as const;

/**
 * Keeps a step's best products, plus those most likely to make a combination possible when the best ones do not fit
 * together: the cheapest, the ones in use, and the ones with the most confirmed partners in the other steps.
 */
function shortlist(ranked: Scored[], others: Array<{ candidates: Scored[]; samePeriod: boolean }>, pairs: PairRules): Scored[] {
  const { bestPerStep, cheapestPerStep, ownedPerStep, connectedPerStep } = SEARCH;
  if (ranked.length <= bestPerStep) return ranked;
  const partners = new Map(
    ranked.map((c) => [c, others.filter((o) => o.candidates.some((other) => isConfirmed(pairs.between(c, other, o.samePeriod).effect))).length]),
  );
  const keep = new Set([
    ...ranked.slice(0, bestPerStep),
    ...ranked.filter(inUse).slice(0, ownedPerStep),
    ...[...ranked].sort((a, b) => a.priceCents - b.priceCents || byPreference(a, b)).slice(0, cheapestPerStep),
    ...[...ranked].sort((a, b) => partners.get(b)! - partners.get(a)! || byPreference(a, b)).slice(0, connectedPerStep),
  ]);
  return ranked.filter((c) => keep.has(c));
}

const cents = (score: number) => Math.round(score * 100);

/**
 * Picks the combination. Required steps are searched exhaustively within a shortlist (branch and bound); a combination is
 * better when it, in this order: fills more steps, needs fewer cautions, uses more products already in use, scores
 * higher, uses fewer different products, costs less. Optional steps are added afterwards, one by one, so an extra product
 * never takes the place or the budget of a required one.
 */
export function assembleRoutine(
  slots: readonly RoutineSlot[],
  candidates: ReadonlyArray<readonly Scored[]>,
  pairs: PairRules,
  budgetCents: number | null,
  fallbackGaps: readonly GapReason[],
): Assembly {
  const ranked = candidates.map((list) => [...list].sort(byPreference));
  const chosen: Array<Scored | null> = slots.map(() => null);
  const required = slots.flatMap((slot, i) => (slot.required ? [i] : []));
  const options = new Map(
    required.map((i) => [
      i,
      shortlist(ranked[i]!, required.filter((j) => j !== i).map((j) => ({ candidates: ranked[j]!, samePeriod: slots[i]!.period === slots[j]!.period })), pairs),
    ]),
  );

  const costOf = (extra?: Scored) => {
    const buy = new Map<string, number>();
    for (const c of [...chosen, extra]) if (c && !c.owned) buy.set(c.productId, c.priceCents);
    return [...buy.values()].reduce((sum, price) => sum + price, 0);
  };
  /** Null when the product cannot join what is chosen; otherwise the number of cautions it brings. */
  const joins = (index: number, candidate: Scored): { ok: true; cautions: number } | { ok: false; gap: GapReason } => {
    let cautions = candidate.cautions.length;
    let gap: GapReason | null = null;
    for (const [j, other] of chosen.entries()) {
      if (!other || j === index) continue;
      if (other.productId === candidate.productId) {
        if (!isDaily(candidate)) gap = 'NO_SUITABLE_PRODUCT';
        continue;
      }
      const { effect } = pairs.between(candidate, other, slots[index]!.period === slots[j]!.period);
      if (effect === 'BLOCK') return { ok: false, gap: 'PRODUCTS_NOT_COMPATIBLE' };
      if (!isConfirmed(effect)) gap = 'COMPATIBILITY_NOT_CONFIRMED';
      if (effect === 'WARN') cautions += 1;
    }
    if (gap) return { ok: false, gap };
    if (budgetCents !== null && costOf(candidate) > budgetCents) return { ok: false, gap: 'BUDGET_LIMIT' };
    return { ok: true, cautions };
  };

  // --- required steps ---
  type Value = [filled: number, cautions: number, inUse: number, score: number, distinct: number, cost: number];
  const better = (a: Value, b: Value) => {
    for (const [i, value] of a.entries()) if (value !== b[i]) return value > b[i]!;
    return false;
  };
  const maxRest = (from: number, of: (c: Scored) => number) =>
    required.slice(from).reduce((sum, i) => sum + Math.max(0, ...options.get(i)!.map(of)), 0);
  const restInUse = required.map((_, d) => maxRest(d, (c) => Number(inUse(c))));
  const restScore = required.map((_, d) => maxRest(d, (c) => cents(c.score)));

  let best: { value: Value; picks: Array<Scored | null> } | null = null;
  let nodes = 0;
  const visit = (depth: number, value: [number, number, number, number]) => {
    const [filled, cautions, owned, score] = value;
    if (depth === required.length) {
      const distinct = new Set(chosen.flatMap((c) => (c ? [c.productId] : []))).size;
      const full: Value = [filled, -cautions, owned, score, -distinct, -costOf()];
      if (!best || better(full, best.value)) best = { value: full, picks: [...chosen] };
      return;
    }
    // Even filling every remaining step perfectly would not beat the best combination found so far.
    const limit: Value = [filled + required.length - depth, -cautions, owned + restInUse[depth]!, score + restScore[depth]!, 0, 0];
    if (best && !better(limit, (best as { value: Value }).value)) return;
    if (nodes >= SEARCH.maxNodes) return;
    const index = required[depth]!;
    for (const candidate of options.get(index)!) {
      nodes += 1;
      const result = joins(index, candidate);
      if (!result.ok) continue;
      chosen[index] = candidate;
      visit(depth + 1, [filled + 1, cautions + result.cautions, owned + Number(inUse(candidate)), score + cents(candidate.score)]);
      chosen[index] = null;
    }
    visit(depth + 1, value);
  };
  visit(0, [0, 0, 0, 0]);
  const found = best as { picks: Array<Scored | null> } | null;
  found?.picks.forEach((pick, i) => (chosen[i] = pick));

  // --- optional steps ---
  const wanted = (c: Scored) => inUse(c) || c.reasons.includes('SUPPORTS_CONCERN') || c.reasons.includes('SUPPORTS_GOAL');
  if (chosen.some(Boolean)) {
    slots.forEach((slot, index) => {
      if (slot.required) return;
      let pick: { candidate: Scored; cautions: number } | null = null;
      for (const candidate of ranked[index]!.filter(wanted)) {
        const result = joins(index, candidate);
        if (result.ok && (!pick || result.cautions < pick.cautions)) pick = { candidate, cautions: result.cautions };
      }
      if (pick) chosen[index] = pick.candidate;
    });
  }

  const assignments = slots.map((slot, index): Assignment => {
    const product = chosen[index]!;
    if (product) return { slot, product, cautions: cautionsFor(index, slots, chosen, pairs), gap: null };
    return { slot, product: null, cautions: [], gap: gapFor(ranked[index]!, (c) => joins(index, c), fallbackGaps[index]!) };
  });
  return {
    // An optional step nobody needs is left out; one that was wanted but not possible is explained.
    assignments: assignments.filter(({ slot, product }, i) => slot.required || product || ranked[i]!.some(wanted)),
    costCents: costOf(),
    complete: required.every((i) => chosen[i]),
    exhaustive: nodes < SEARCH.maxNodes,
  };
}

/** Cautions of one step: those of the product itself and those towards the other products. */
export function cautionsFor(index: number, slots: ReadonlyArray<{ period: Period }>, chosen: ReadonlyArray<Scored | null>, pairs: PairRules): Caution[] {
  const product = chosen[index];
  if (!product) return [];
  const all = [...product.cautions, ...chosen.flatMap((other, j) => (other && j !== index ? pairs.cautionsBetween(product, other, slots[index]!.period === slots[j]!.period) : []))];
  return [...new Map(all.map((c) => [c.ruleId, c])).values()];
}

/** The most useful explanation: what would have to change for the closest candidate. */
function gapFor(ranked: Scored[], joins: (c: Scored) => { ok: true } | { ok: false; gap: GapReason }, fallback: GapReason): GapReason {
  if (ranked.length === 0) return fallback;
  const gaps = new Set(ranked.flatMap((c) => { const r = joins(c); return r.ok ? [] : [r.gap]; }));
  return (['BUDGET_LIMIT', 'COMPATIBILITY_NOT_CONFIRMED', 'PRODUCTS_NOT_COMPATIBLE'] as const).find((gap) => gaps.has(gap)) ?? 'NO_SUITABLE_PRODUCT';
}

/** Why a step has no candidate at all, from the reasons its products were removed for. */
export function emptyStepReason(excluded: ReadonlyArray<readonly ExclusionReason[]>): GapReason {
  if (excluded.length === 0) return 'NO_APPROVED_PRODUCT';
  if (excluded.some((r) => r.length === 1 && r[0] === 'OUT_OF_STOCK')) return 'OUT_OF_STOCK';
  if (excluded.some((r) => r.length === 1 && r[0] === 'GENERAL_CARE_NOT_CONFIRMED')) return 'GENERAL_CARE_RESTRICTION';
  return 'NO_SUITABLE_PRODUCT';
}

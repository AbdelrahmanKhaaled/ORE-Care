import { describe, expect, it } from 'vitest';

import type { RoutineIneligibilityReason } from '@/modules/product-intelligence/product-intelligence.types.js';
import {
  assembleRoutine, blockReasons, emptyStepReason, exclusionReasons, fitsSlot, isConfirmed, isDaily, PairRules, scoreCandidate, WEIGHTS,
  type Candidate, type Scored,
} from '@/modules/skin-routine/routine-engine.js';
import type { RoutineSlot } from '@/modules/skin-routine/routine-template.js';

import { allowAll, candidate, context, random, rule, skinTypeRule, SKIN_TYPES, slot, type ContextOptions } from '../../helpers/routine-fixtures.js';

const exclude = (c: Candidate, options: ContextOptions = {}) => exclusionReasons(c, context(options), SKIN_TYPES);

/** The engine as the planner runs it. */
function assemble(slots: RoutineSlot[], products: Candidate[], rules = allowAll(products), options: ContextOptions = {}, budgetCents: number | null = null) {
  const customer = context(options);
  const lists = slots.map((s) => products.filter((p) => fitsSlot(p, s) && exclusionReasons(p, customer, SKIN_TYPES).length === 0).map((p) => scoreCandidate(p, customer, rules, SKIN_TYPES)));
  const pairs = new PairRules(rules);
  return { ...assembleRoutine(slots, lists, pairs, budgetCents, slots.map(() => emptyStepReason([]))), lists, pairs };
}
const picked = (result: { assignments: Array<{ product: Scored | null; gap: unknown }> }) => result.assignments.map((a) => a.product?.productId ?? a.gap);

describe('customers nothing may be chosen for', () => {
  it.each([
    ['no profile', null, ['NO_PROFILE']],
    ['no permission, whatever else is missing', context({ personalization: { status: 'DENIED', allowed: false } as never, missing: ['skinType'] as never }), ['PERSONALIZATION_NOT_ALLOWED']],
    ['required answers missing', context({ missing: ['skinType'] as never }), ['PROFILE_INCOMPLETE']],
    ['an unknown or unlisted allergy', context({ allergies: { status: 'UNKNOWN', blocksAutomaticSelection: true } }), ['ALLERGY_INFORMATION_INSUFFICIENT']],
    ['a complete profile', context(), []],
  ])('%s', (_, customer, expected) => expect(blockReasons(customer)).toEqual(expected));
});

describe('hard filters', () => {
  it('accepts an approved product in stock', () => expect(exclude(candidate('p'))).toEqual([]));

  it.each<[RoutineIneligibilityReason, string]>([
    ['PRODUCT_NOT_FOUND', 'PRODUCT_UNAVAILABLE'], ['PRODUCT_INACTIVE', 'PRODUCT_UNAVAILABLE'], ['NOT_CLASSIFIED', 'PRODUCT_DATA_INCOMPLETE'],
    ['NOT_FACE_SKINCARE', 'PRODUCT_NOT_FOR_ROUTINES'], ['ROUTINE_DISABLED', 'PRODUCT_NOT_FOR_ROUTINES'], ['METADATA_INCOMPLETE', 'PRODUCT_DATA_INCOMPLETE'],
    ['INVALID_USAGE_CONFIGURATION', 'PRODUCT_DATA_INCOMPLETE'], ['STEP_INACTIVE', 'PRODUCT_NOT_FOR_ROUTINES'], ['NOT_APPROVED', 'PRODUCT_NOT_APPROVED'],
    ['APPROVAL_STALE', 'PRODUCT_APPROVAL_OUTDATED'], ['BLOCKED_FOR_ALL_SKIN_TYPES', 'SKIN_TYPE_NOT_SUITABLE'],
  ])('keeps the product eligibility verdict %s', (reason, expected) => expect(exclude(candidate('p', { reasons: [reason] }))).toContain(expected));

  it('removes a declared allergen, also when the product only may contain it', () => {
    const allergies = { status: 'SELECTED' as const, ingredientIds: ['nut'] };
    expect(exclude(candidate('p', { ingredients: ['nut'] }), { allergies })).toEqual(['CONTAINS_DECLARED_ALLERGEN']);
    expect(exclude(candidate('p', { state: { allergens: [{ ingredientId: 'nut', presence: 'MAY_CONTAIN' }] as never } }), { allergies })).toEqual(['CONTAINS_DECLARED_ALLERGEN']);
    expect(exclude(candidate('p', { ingredients: ['oat'] }), { allergies })).toEqual([]);
  });

  it('needs the customer’s own skin type, and every active one when it is unknown', () => {
    const some = candidate('p', { state: { skinTypeIds: ['type-a', 'type-b'] } });
    expect(exclude(some, { skinType: 'type-a' })).toEqual([]);
    expect(exclude(some, { skinType: 'type-c' })).toEqual(['SKIN_TYPE_NOT_SUITABLE']);
    expect(exclude(some, { skinType: null })).toEqual(['SKIN_TYPE_NOT_SUITABLE']);
    expect(exclude(candidate('p'), { skinType: null })).toEqual([]);
    expect(exclude(candidate('p', { blockedSkinTypeIds: ['type-a'] }), { skinType: 'type-a' })).toEqual(['SKIN_TYPE_NOT_SUITABLE']);
  });

  it.each(['UNKNOWN', 'NOT_SUITABLE'] as const)('gives a product that is %s for sensitive skin only to a customer whose skin rarely reacts', (sensitiveSkin) => {
    const product = candidate('p', { state: { sensitiveSkin } });
    expect(exclude(product, { sensitivity: 'LOW' })).toEqual([]);
    for (const sensitivity of ['MODERATE', 'HIGH', null] as const) expect(exclude(product, { sensitivity })).toEqual(['NOT_FOR_SENSITIVE_SKIN']);
  });

  it.each(['UNKNOWN', 'NOT_SUITABLE'] as const)('never gives a product that is %s for general care to a customer under 18 or of unknown age', (generalCare) => {
    const product = candidate('p', { state: { generalCare } });
    expect(exclude(product, { carePath: 'GENERAL_CARE' })).toEqual(['GENERAL_CARE_NOT_CONFIRMED']);
    expect(exclude(product)).toEqual([]);
  });

  it('needs stock only for products the customer has to buy', () => {
    expect(exclude(candidate('p', { inStock: false }))).toEqual(['OUT_OF_STOCK']);
    expect(exclude(candidate('p', { inStock: false, owned: 'IN_USE' }))).toEqual([]);
  });

  it('does not let an owned product past any other filter', () => {
    const owned = candidate('p', { owned: 'IN_USE', reasons: ['NOT_APPROVED'], ingredients: ['nut'], state: { skinTypeIds: [], sensitiveSkin: 'UNKNOWN' } });
    expect(exclude(owned, { sensitivity: null, allergies: { ingredientIds: ['nut'] } })).toEqual(['PRODUCT_NOT_APPROVED', 'CONTAINS_DECLARED_ALLERGEN', 'SKIN_TYPE_NOT_SUITABLE', 'NOT_FOR_SENSITIVE_SKIN']);
  });

  it('uses a product only in its own step and half of the day, and only a daily one in a required step', () => {
    const night = candidate('p', { step: 'SERUM', state: { useMorning: false } });
    expect(fitsSlot(night, slot('SERUM', 'NIGHT', false))).toBe(true);
    expect(fitsSlot(night, slot('SERUM', 'MORNING', false))).toBe(false);
    expect(fitsSlot(night, slot('TONER', 'NIGHT', false))).toBe(false);
    const weekly = candidate('p', { state: { usageFrequency: 'WEEKLY_LIMIT', maxUsesPerWeek: 2 } });
    expect(fitsSlot(weekly, slot('CLEANSER', 'MORNING', true))).toBe(false);
    expect(fitsSlot(weekly, slot('CLEANSER', 'MORNING', false))).toBe(true);
  });
});

describe('scoring', () => {
  const score = (c: Candidate, options: ContextOptions = {}, rules = allowAll([c])) => scoreCandidate(c, context(options), rules, SKIN_TYPES);

  it('has weights that add up to 100', () => expect(Object.values(WEIGHTS).reduce<number>((a, b) => a + b, 0)).toBe(100));

  it('matches the worked example in the engine specification', () => {
    const product = candidate('p', { priceCents: 5000, state: { skinTypeIds: ['type-a'], skinConcernIds: ['c1'], beautyGoalIds: ['g1'], adminPriority: 40 } });
    const result = score(product, { concerns: ['c1', 'c2'], goals: ['g1'], preferences: { budget: { amount: 200, currency: 'SAR' } } }, [skinTypeRule('g:p', 'type-a', 'ALLOW')]);
    expect(result.signals).toEqual({ skinType: 1, concerns: 0.5, ingredients: 1, preferences: 1, budget: 0.75, priority: 0.4 });
    // 30 + 12.5 + 20 + 10 + 7.5 + 2
    expect(result.score).toBe(82);
  });

  it('adds nothing, and gives the weight to nobody, where there is no verified data', () => {
    const result = score(candidate('p'));
    expect(result.signals).toMatchObject({ concerns: null, ingredients: null, preferences: null, budget: null });
    expect(result.score).toBe(18); // 0.6 of the skin type weight
    expect(score(candidate('p'), { skinType: null }).signals).toMatchObject({ skinType: null, ingredients: null });
  });

  it('never counts another skin type’s rule or an unreviewed ingredient as evidence', () => {
    expect(score(candidate('p', { ingredients: ['x'] }), {}, [skinTypeRule('g:p', 'type-b', 'ALLOW')]).signals.ingredients).toBeNull();
  });

  it('turns a warning for the skin type into a caution instead of a point', () => {
    const result = score(candidate('p'), {}, [skinTypeRule('g:p', 'type-a', 'WARN')]);
    expect(result.signals.ingredients).toBe(0);
    expect(result.cautions).toEqual([expect.objectContaining({ code: 'SKIN_TYPE', textEn: 'g:p for type-a' })]);
  });

  it.each([-50, 0, 100, 1_000_000])('caps the store’s priority %i at its own weight', (adminPriority) => {
    const base = score(candidate('p')).score;
    const boosted = score(candidate('p', { state: { adminPriority } })).score;
    expect(boosted - base).toBeGreaterThanOrEqual(0);
    expect(boosted - base).toBeLessThanOrEqual(WEIGHTS.priority);
  });

  it('explains only what is true for this customer', () => {
    const product = candidate('p', { owned: 'IN_USE', state: { skinConcernIds: ['c1'], beautyGoalIds: ['g1'] } });
    expect(score(product).reasons).toEqual(['MATCHES_SKIN_TYPE', 'ALREADY_OWNED']);
    expect(score(product, { skinType: null, sensitivity: 'HIGH', concerns: ['c1'], goals: ['g1'], carePath: 'GENERAL_CARE' }).reasons).toEqual([
      'SUITS_ALL_SKIN_TYPES', 'SUITS_SENSITIVE_SKIN', 'SUPPORTS_CONCERN', 'SUPPORTS_GOAL', 'GENERAL_CARE', 'ALREADY_OWNED',
    ]);
  });
});

describe('combinations', () => {
  const morning = [slot('CLEANSER'), slot('MOISTURIZER')];
  const cleanser = (id: string, options: Parameters<typeof candidate>[1] = {}) => candidate(id, { step: 'CLEANSER', ...options });
  const cream = (id: string, options: Parameters<typeof candidate>[1] = {}) => candidate(id, { step: 'MOISTURIZER', ...options });
  const best = { state: { adminPriority: 100 } };

  it('leaves a step empty rather than using two products no approved rule covers', () => {
    const result = assemble(morning, [cleanser('a'), cream('b')], []);
    expect(picked(result)).toEqual(['a', 'COMPATIBILITY_NOT_CONFIRMED']);
    expect(result.complete).toBe(false);
  });

  it('finds the combination when the best product of each step cannot be used together', () => {
    const products = [cleanser('a1', best), cleanser('a2'), cream('b1', best), cream('b2')];
    const result = assemble(morning, products, allowAll(products, { 'a1|b1': 'BLOCK', 'a1|b2': null }));
    expect(picked(result)).toEqual(['a2', 'b1']);
    expect(result.complete).toBe(true);
  });

  it('finds it even when the only product that fits is far down the list', () => {
    const cleansers = Array.from({ length: 30 }, (_, i) => cleanser(`a${String(i).padStart(2, '0')}`, { state: { adminPriority: 100 - i } }));
    const only = cream('b');
    const result = assemble(morning, [...cleansers, only], [rule('g:a29', 'g:b', 'ALLOW')]);
    expect(picked(result)).toEqual(['a29', 'b']);
  });

  it('reports a forbidden combination as such', () => {
    expect(picked(assemble(morning, [cleanser('a'), cream('b')], [rule('g:a', 'g:b', 'BLOCK')]))).toEqual(['a', 'PRODUCTS_NOT_COMPATIBLE']);
  });

  it('may use products apart that must not be used in the same half of the day', () => {
    const split = [slot('CLEANSER', 'MORNING'), slot('MOISTURIZER', 'NIGHT')];
    const products = [cleanser('a'), cream('b')];
    const rules = [rule('g:a', 'g:b', 'ALLOW', 'SAME_ROUTINE'), rule('g:a', 'g:b', 'BLOCK', 'SAME_PERIOD')];
    expect(picked(assemble(split, products, rules))).toEqual(['a', 'b']);
    expect(picked(assemble(morning, products, rules))).toEqual(['a', 'PRODUCTS_NOT_COMPATIBLE']);
    // Blocked together says nothing about being fine apart.
    expect(picked(assemble(split, products, [rule('g:a', 'g:b', 'BLOCK', 'SAME_PERIOD')]))).toEqual(['a', 'COMPATIBILITY_NOT_CONFIRMED']);
  });

  it('uses a combination with a warning only when there is none without, and shows the warning on both products', () => {
    const products = [cleanser('a'), cream('b1', best), cream('b2')];
    const rules = allowAll(products, { 'a|b1': 'WARN' });
    expect(picked(assemble(morning, products, rules))).toEqual(['a', 'b2']);
    const forced = assemble(morning, products.slice(0, 2), rules);
    expect(forced.assignments.map((a) => a.cautions.map((c) => c.textEn))).toEqual([['g:a with g:b1'], ['g:a with g:b1']]);
  });

  it('counts a product that is used twice once, and an owned one not at all', () => {
    const slots = [slot('CLEANSER', 'MORNING'), slot('CLEANSER', 'NIGHT'), slot('MOISTURIZER', 'NIGHT')];
    const result = assemble(slots, [cleanser('a', { priceCents: 3000 }), cream('b', { priceCents: 9000, owned: 'IN_USE' })], undefined, {}, 3000);
    expect(picked(result)).toEqual(['a', 'a', 'b']);
    expect(result.costCents).toBe(3000);
  });

  it('never goes over the budget, and says so', () => {
    const products = [cleanser('a', { priceCents: 3000 }), cream('b1', { priceCents: 3000, ...best }), cream('b2', { priceCents: 1500 })];
    expect(picked(assemble(morning, products, undefined, {}, 4500))).toEqual(['a', 'b2']);
    const tight = assemble(morning, products, undefined, {}, 3500);
    expect(tight.assignments.filter((a) => a.product)).toHaveLength(1);
    expect(tight.assignments.find((a) => !a.product)?.gap).toBe('BUDGET_LIMIT');
    expect(picked(assemble(morning, products, undefined, {}, 0))).toEqual(['BUDGET_LIMIT', 'BUDGET_LIMIT']);
  });

  it('never spends the budget of a required step on an optional one', () => {
    const slots = [slot('SERUM', 'MORNING', false), slot('CLEANSER')];
    const products = [candidate('s', { step: 'SERUM', priceCents: 2000, state: { skinConcernIds: ['c1'] } }), cleanser('a', { priceCents: 2000 })];
    expect(picked(assemble(slots, products, undefined, { concerns: ['c1'] }, 2000))).toEqual(['BUDGET_LIMIT', 'a']);
    expect(picked(assemble(slots, products, undefined, { concerns: ['c1'] }, 4000))).toEqual(['s', 'a']);
  });

  it('adds an optional product only when it matches something the customer asked for', () => {
    const slots = [slot('CLEANSER'), slot('SERUM', 'MORNING', false)];
    const products = [cleanser('a'), candidate('s', { step: 'SERUM', state: { skinConcernIds: ['c1'] } })];
    expect(picked(assemble(slots, products))).toEqual(['a']);
    expect(picked(assemble(slots, products, undefined, { concerns: ['c1'] }))).toEqual(['a', 's']);
  });

  it('puts a product with a limited frequency in one step only', () => {
    const slots = [slot('CLEANSER'), slot('SERUM', 'MORNING', false), slot('SERUM', 'NIGHT', false)];
    const serum = candidate('s', { step: 'SERUM', state: { usageFrequency: 'WEEKLY_LIMIT', maxUsesPerWeek: 3, skinConcernIds: ['c1'] } });
    expect(picked(assemble(slots, [cleanser('a'), serum], undefined, { concerns: ['c1'] }))).toEqual(['a', 's', 'NO_SUITABLE_PRODUCT']);
  });

  it('prefers a product the customer is already using', () => {
    expect(picked(assemble([slot('CLEANSER')], [cleanser('a', best), cleanser('b', { owned: 'IN_USE' })]))).toEqual(['b']);
  });
});

describe('properties of every generated routine', () => {
  const required = [slot('CLEANSER', 'MORNING'), slot('MOISTURIZER', 'MORNING'), slot('SUNSCREEN', 'MORNING'), slot('CLEANSER', 'NIGHT')];
  const slots = [...required, slot('SERUM', 'NIGHT', false)];

  /** A shop with every kind of flaw, a customer and a budget. */
  function world(seed: number, perStep: number) {
    const next = random(seed);
    const chance = (p: number) => next() < p;
    const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
    const products = ['CLEANSER', 'MOISTURIZER', 'SUNSCREEN', 'SERUM'].flatMap((step) =>
      Array.from({ length: perStep }, (_, i) =>
        candidate(`${step}-${i}`, {
          step,
          priceCents: 500 + Math.floor(next() * 5000),
          inStock: chance(0.85),
          owned: chance(0.15) ? pick(['IN_USE', 'NOT_IN_USE'] as never[]) : null,
          reasons: chance(0.1) ? [pick(['NOT_APPROVED', 'APPROVAL_STALE', 'METADATA_INCOMPLETE'] as const)] : [],
          ingredients: chance(0.2) ? ['nut'] : ['oat'],
          state: {
            adminPriority: pick([0, 50, 100, 1_000_000]),
            skinTypeIds: chance(0.8) ? SKIN_TYPES : ['type-b'],
            sensitiveSkin: pick(['SUITABLE', 'SUITABLE', 'UNKNOWN', 'NOT_SUITABLE'] as const),
            generalCare: pick(['SUITABLE', 'SUITABLE', 'UNKNOWN'] as const),
            usageFrequency: pick(['DAILY', 'DAILY', 'DAILY', 'WEEKLY_LIMIT'] as const),
            maxUsesPerWeek: 2,
            skinConcernIds: chance(0.5) ? ['c1'] : [],
          },
        }),
      ),
    );
    const except = Object.fromEntries(
      allowAll(products).flatMap((r) => (chance(0.35) ? [[r.id.replace('SAME_ROUTINE:', '').replace(/^g:/, '').replace(':g:', '|'), pick(['BLOCK', 'WARN', null] as const)]] : [])),
    );
    const options: ContextOptions = {
      skinType: pick(['type-a', 'type-b', null]), sensitivity: pick(['LOW', 'LOW', 'HIGH', null] as const), concerns: chance(0.7) ? ['c1'] : [],
      carePath: chance(0.2) ? 'GENERAL_CARE' : 'STANDARD', allergies: chance(0.5) ? { status: 'SELECTED', ingredientIds: ['nut'] } : {},
    };
    return { products, rules: allowAll(products, except), options, budget: chance(0.5) ? Math.floor(next() * 12000) : null, next };
  }

  it('passes every hard filter, every pair rule and the budget, at any priority', () => {
    let filled = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const { products, rules, options, budget } = world(seed, 7);
      const customer = context(options);
      const result = assemble(slots, products, rules, options, budget);
      const chosen = result.assignments.flatMap((a) => (a.product ? [{ ...a, product: a.product }] : []));
      filled += chosen.length;
      for (const [i, a] of chosen.entries()) {
        expect(exclusionReasons(a.product, customer, SKIN_TYPES), `seed ${seed}`).toEqual([]);
        expect(fitsSlot(a.product, a.slot), `seed ${seed}`).toBe(true);
        for (const b of chosen.slice(i + 1)) {
          expect(isConfirmed(result.pairs.between(a.product, b.product, a.slot.period === b.slot.period).effect), `seed ${seed}`).toBe(true);
          if (a.product.productId === b.product.productId) expect(isDaily(a.product), `seed ${seed}`).toBe(true);
        }
      }
      const buy = new Map(chosen.filter((a) => !a.product.owned).map((a) => [a.product.productId, a.product.priceCents]));
      expect(result.costCents).toBe([...buy.values()].reduce((x, y) => x + y, 0));
      if (budget !== null) expect(result.costCents, `seed ${seed}`).toBeLessThanOrEqual(budget);
      expect(result.assignments.every((a) => (a.product === null) !== (a.gap === null))).toBe(true);
      expect(result.complete).toBe(result.assignments.every((a) => !a.slot.required || a.product));
    }
    expect(filled).toBeGreaterThan(400);
  });

  it('does not depend on the order in which products and rules are read', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const { products, rules, options, budget, next } = world(seed, 7);
      const shuffle = <T>(items: T[]) => items.map((item) => [next(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
      expect(picked(assemble(slots, shuffle(products), shuffle(rules), options, budget)), `seed ${seed}`).toEqual(picked(assemble(slots, products, rules, options, budget)));
    }
  });

  it('fills as many required steps as trying every combination does, with no more cautions and no lower score', () => {
    for (let seed = 1; seed <= 150; seed += 1) {
      const { products, rules, options, budget } = world(seed, 4);
      const { assignments, lists, pairs } = assemble(required, products, rules, options, budget);
      const value = (chosen: Array<Scored | null>) => {
        const used = chosen.flatMap((c, i) => (c ? [{ c, period: required[i]!.period }] : []));
        const warned = used.reduce((sum, a, i) => sum + a.c.cautions.length + used.slice(i + 1).filter((b) => pairs.between(a.c, b.c, a.period === b.period).effect === 'WARN').length, 0);
        return [used.length, -warned, used.filter((u) => u.c.owned === 'IN_USE').length, used.reduce((sum, u) => sum + Math.round(u.c.score * 100), 0)];
      };
      let best = [-1, 0, 0, 0];
      const visit = (index: number, chosen: Array<Scored | null>) => {
        if (index === required.length) {
          const used = chosen.flatMap((c, i) => (c ? [{ c, period: required[i]!.period }] : []));
          if (used.some((a, i) => used.slice(i + 1).some((b) => !isConfirmed(pairs.between(a.c, b.c, a.period === b.period).effect)))) return;
          const cost = [...new Map(used.filter((u) => !u.c.owned).map((u) => [u.c.productId, u.c.priceCents])).values()].reduce((x, y) => x + y, 0);
          if (budget !== null && cost > budget) return;
          const v = value(chosen);
          const difference = v.map((n, i) => n - best[i]!).find((d) => d !== 0) ?? 0;
          if (difference > 0) best = v;
          return;
        }
        for (const c of [null, ...lists[index]!]) visit(index + 1, [...chosen, c]);
      };
      visit(0, []);
      expect(value(assignments.map((a) => a.product)), `seed ${seed}`).toEqual(best);
    }
  });

  it('stays fast and within its limit with many products per step', () => {
    const started = performance.now();
    for (let seed = 1; seed <= 5; seed += 1) {
      const { products, rules, options } = world(seed, 60);
      expect(assemble(slots, products, rules, options).exhaustive).toBe(true);
    }
    expect(performance.now() - started).toBeLessThan(20_000);
    // The runner must wait longer than the limit above, or it stops the test at 5 seconds on a busy machine.
  }, 30_000);
});

it('explains an empty step by the closest candidate', () => {
  expect(emptyStepReason([])).toBe('NO_APPROVED_PRODUCT');
  expect(emptyStepReason([['PRODUCT_NOT_APPROVED'], ['OUT_OF_STOCK']])).toBe('OUT_OF_STOCK');
  expect(emptyStepReason([['GENERAL_CARE_NOT_CONFIRMED', 'OUT_OF_STOCK'], ['GENERAL_CARE_NOT_CONFIRMED']])).toBe('GENERAL_CARE_RESTRICTION');
  expect(emptyStepReason([['SKIN_TYPE_NOT_SUITABLE', 'OUT_OF_STOCK']])).toBe('NO_SUITABLE_PRODUCT');
});

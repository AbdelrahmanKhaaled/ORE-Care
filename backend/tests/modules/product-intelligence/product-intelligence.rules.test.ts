import { describe, expect, it } from 'vitest';

import { canonicalLabels } from '@/common/utils/skin-taxonomy.js';
import {
  applyPatch,
  blockedSkinTypes,
  changedFields,
  computeCompleteness,
  contradictsOtherScope,
  EMPTY_STATE,
  encodeMissing,
  findContradictions,
  isSafetyChange,
  PRODUCT_FACT_FIELDS,
  resolvePair,
  routineReasons,
  rulePairKey,
  strongestEffect,
  TEMPLATE_FIELDS,
  type EligibilityInput,
} from '@/modules/product-intelligence/product-intelligence.rules.js';
import type { ActiveRule, IntelligenceField, IntelligencePatch, IntelligenceState } from '@/modules/product-intelligence/product-intelligence.types.js';

/** Synthetic data: ids are plain letters and nothing here describes a real product. */
const complete: IntelligenceState = {
  ...EMPTY_STATE,
  careClass: 'FACE_SKINCARE',
  routineStepId: 'step',
  useMorning: true,
  useEvening: false,
  usageFrequency: 'DAILY',
  instructionsAr: 'نص تجريبي',
  instructionsEn: 'Synthetic text',
  ingredientsDeclaration: 'COMPLETE',
  allergenDeclaration: 'NONE_DECLARED',
  sensitiveSkin: 'SUITABLE',
  restrictionStatus: 'NONE',
  routineEnabled: true,
  skinTypeIds: ['oily'],
  beautyGoalIds: ['goal'],
  ingredients: [{ ingredientId: 'a', isKey: true }, { ingredientId: 'b', isKey: false }],
};
const none = new Set<string>();

describe('completeness', () => {
  it('counts an untouched product as unclassified, with every field missing', () => {
    const { routine, recommendation, missing } = computeCompleteness(EMPTY_STATE);
    expect(routine).toMatchObject({ percent: 0 });
    expect(routine.missing).toHaveLength(11);
    expect(recommendation).toEqual({ percent: 0, missing: ['CLASSIFICATION', 'SKIN_TYPES', 'CONCERNS_OR_GOALS'] });
    expect(missing).toHaveLength(12);
  });

  it('is 100% with nothing missing when everything is answered, including "no" answers', () => {
    expect(computeCompleteness(complete)).toEqual({
      routine: { percent: 100, missing: [] },
      recommendation: { percent: 100, missing: [] },
      missing: [],
    });
  });

  it.each<[string, IntelligencePatch, string]>([
    ['a partial ingredient list', { ingredientsDeclaration: 'PARTIAL' }, 'INGREDIENTS'],
    ['allergens not provided', { allergenDeclaration: 'NOT_PROVIDED' }, 'ALLERGENS'],
    ['an unanswered period', { useEvening: null }, 'USAGE_PERIOD'],
    ['unknown sensitive-skin status', { sensitiveSkin: 'UNKNOWN' }, 'SENSITIVE_SKIN'],
    ['a warning in one language only', { restrictionStatus: 'HAS_RESTRICTIONS', warningsEn: 'Synthetic' }, 'RESTRICTIONS'],
    ['no Arabic instructions', { instructionsAr: null }, 'INSTRUCTIONS_AR'],
    ['no concern and no goal', { beautyGoalIds: [] }, 'CONCERNS_OR_GOALS'],
  ])('reports %s as missing', (_name, patch, field) => {
    expect(computeCompleteness({ ...complete, ...patch }).missing).toEqual([field]);
  });

  it('does not ask for routine data on products that cannot be in a routine', () => {
    const { routine, recommendation } = computeCompleteness({ ...EMPTY_STATE, careClass: 'HAIR_CARE' });
    expect(routine).toEqual({ percent: null, missing: [] });
    expect(recommendation).toEqual({ percent: 100, missing: [] });
  });

  it('stores missing fields so that one code can be matched exactly', () => {
    expect(encodeMissing([])).toBe('');
    expect(encodeMissing(['INGREDIENTS', 'ALLERGENS'])).toBe(',INGREDIENTS,ALLERGENS,');
  });
});

describe('contradictions', () => {
  it('accepts complete and empty data', () => {
    expect(findContradictions(complete, none)).toEqual([]);
    expect(findContradictions(EMPTY_STATE, none)).toEqual([]);
  });

  it.each<[string, IntelligencePatch, IntelligenceField]>([
    ['weekly limit without a number', { usageFrequency: 'WEEKLY_LIMIT', maxUsesPerWeek: null }, 'maxUsesPerWeek'],
    ['a number without the weekly limit', { maxUsesPerWeek: 3 }, 'maxUsesPerWeek'],
    ['neither morning nor evening', { useMorning: false, useEvening: false }, 'useMorning'],
    ['ingredients marked as not provided', { ingredientsDeclaration: 'NOT_PROVIDED' }, 'ingredientsDeclaration'],
    ['a complete list without ingredients', { ingredients: [] }, 'ingredients'],
    ['declared allergens without any', { allergenDeclaration: 'DECLARED' }, 'allergens'],
    ['allergens with "none declared"', { allergens: [{ ingredientId: 'a', presence: 'CONTAINS' }] }, 'allergenDeclaration'],
    ['restrictions without text', { restrictionStatus: 'HAS_RESTRICTIONS' }, 'warningsEn'],
    ['a warning on a product without restrictions', { warningsEn: 'Synthetic' }, 'restrictionStatus'],
    ['a routine product that is not face skincare', { careClass: 'BODY_CARE' }, 'routineEnabled'],
  ])('refuses %s', (_name, patch, path) => {
    expect(findContradictions({ ...complete, ...patch }, none).map((p) => p.path)).toContain(path);
  });

  it('refuses "no allergens" when the list contains a known allergen', () => {
    expect(findContradictions(complete, new Set(['b']))).toMatchObject([{ path: 'allergenDeclaration' }]);
  });
});

describe('safety changes', () => {
  it.each<[IntelligencePatch, boolean]>([
    [{ ingredients: [{ ingredientId: 'a', isKey: true }] }, true],
    [{ allergenDeclaration: 'NOT_PROVIDED' }, true],
    [{ skinTypeIds: ['oily', 'dry'] }, true],
    [{ useEvening: true }, true],
    [{ usageFrequency: 'EVERY_OTHER_DAY' }, true],
    [{ instructionsEn: 'Other' }, true],
    [{ sensitiveSkin: 'NOT_SUITABLE' }, true],
    [{ careClass: 'OTHER' }, true],
    [{ adminPriority: 10 }, false],
    [{ routineEnabled: false }, false],
    [{ recommendationEnabled: false }, false],
    [{ skinConcernIds: ['c'] }, false],
    [{ beautyGoalIds: [] }, false],
    [{ ingredientsSource: 'Synthetic label' }, false],
    [{ ingredients: [{ ingredientId: 'b', isKey: true }, { ingredientId: 'a', isKey: false }] }, false],
  ])('%j -> %s', (patch, expected) => {
    const after = applyPatch(complete, patch);
    expect(changedFields(complete, after)).toHaveLength(1);
    expect(isSafetyChange(complete, after)).toBe(expected);
  });

  it('ignores the order of selections and drops the weekly limit with its frequency', () => {
    const weekly = applyPatch(complete, { usageFrequency: 'WEEKLY_LIMIT', maxUsesPerWeek: 2 });
    expect(applyPatch(weekly, { usageFrequency: 'DAILY' }).maxUsesPerWeek).toBeNull();
    const two = { ...complete, skinTypeIds: ['a', 'b'] };
    expect(changedFields(two, { ...two, skinTypeIds: ['b', 'a'] })).toEqual([]);
  });

  it('never lets a template hold ingredients, allergens, warnings, switches or review data', () => {
    const forbidden = [...PRODUCT_FACT_FIELDS, 'routineEnabled', 'recommendationEnabled'];
    expect(TEMPLATE_FIELDS.filter((field) => (forbidden as string[]).includes(field))).toEqual([]);
  });
});

describe('compatibility', () => {
  const rule = (over: Partial<ActiveRule>): ActiveRule => ({
    id: 'r', scope: 'SAME_ROUTINE', effect: 'BLOCK', left: { type: 'INGREDIENT', id: 'a' }, right: { type: 'INGREDIENT', id: 'b' },
    skinTypeId: null, reasonAr: null, reasonEn: 'Synthetic', ...over,
  });
  const product = (ingredients: string[], groups: string[] = []) => ({ ingredientIds: new Set(ingredients), groupIds: new Set(groups) });

  it('says unknown, not compatible, when no rule matches', () => {
    expect(resolvePair(product(['a']), product(['c']), [rule({})])).toEqual({ sameRoutine: 'UNKNOWN', samePeriod: 'UNKNOWN', ruleIds: [] });
    expect(resolvePair(product([]), product([]), [])).toMatchObject({ sameRoutine: 'UNKNOWN' });
  });

  it('gives the same answer whichever product comes first, also through groups', () => {
    const rules = [rule({ left: { type: 'GROUP', id: 'g' } })];
    const expected = { sameRoutine: 'BLOCK', samePeriod: 'BLOCK', ruleIds: ['r'] };
    expect(resolvePair(product(['x'], ['g']), product(['b']), rules)).toEqual(expected);
    expect(resolvePair(product(['b']), product(['x'], ['g']), rules)).toEqual(expected);
  });

  it('resolves BLOCK > WARN > ALLOW and keeps the period separate from the routine', () => {
    expect(strongestEffect(['ALLOW', 'BLOCK', 'WARN'])).toBe('BLOCK');
    expect(strongestEffect(['ALLOW', 'WARN', 'UNKNOWN'])).toBe('WARN');
    expect(strongestEffect([])).toBe('UNKNOWN');
    const rules = [rule({ id: '1', effect: 'ALLOW' }), rule({ id: '2', scope: 'SAME_PERIOD', effect: 'BLOCK' })];
    expect(resolvePair(product(['a']), product(['b']), rules)).toMatchObject({ sameRoutine: 'ALLOW', samePeriod: 'BLOCK' });
  });

  it('keeps skin type rules one-way and out of the pair result', () => {
    const rules = [rule({ scope: 'SKIN_TYPE', right: null, skinTypeId: 'dry' }), rule({ id: 'w', scope: 'SKIN_TYPE', right: null, skinTypeId: 'oily', effect: 'WARN' })];
    expect(blockedSkinTypes(product(['a']), rules)).toEqual(['dry']);
    expect(blockedSkinTypes(product(['b']), rules)).toEqual([]);
    expect(resolvePair(product(['a']), product(['b']), rules).sameRoutine).toBe('UNKNOWN');
  });

  it('identifies a pair the same way round or reversed, and detects contradicting scopes', () => {
    const a = { type: 'INGREDIENT', id: '1' } as const;
    const b = { type: 'GROUP', id: '2' } as const;
    expect(rulePairKey('SAME_PERIOD', a, b, null)).toBe(rulePairKey('SAME_PERIOD', b, a, null));
    expect(rulePairKey('SAME_PERIOD', a, b, null)).not.toBe(rulePairKey('SAME_ROUTINE', a, b, null));
    expect(contradictsOtherScope('SAME_ROUTINE', 'BLOCK', { scope: 'SAME_PERIOD', effect: 'ALLOW' })).toBe(true);
    expect(contradictsOtherScope('SAME_PERIOD', 'WARN', { scope: 'SAME_ROUTINE', effect: 'BLOCK' })).toBe(true);
    expect(contradictsOtherScope('SAME_PERIOD', 'BLOCK', { scope: 'SAME_ROUTINE', effect: 'ALLOW' })).toBe(false);
  });
});

describe('routine eligibility', () => {
  const input = (over: Partial<EligibilityInput> = {}, patch: IntelligencePatch = {}): EligibilityInput => {
    const state = { ...complete, ...patch };
    return { productActive: true, state, completeness: computeCompleteness(state), stepActive: true, approved: true, approvalCurrent: true, blockedSkinTypeIds: [], ...over };
  };

  it('accepts only a complete, approved, enabled, active face product', () => {
    expect(routineReasons(input())).toEqual([]);
  });

  it.each([
    ['PRODUCT_INACTIVE', input({ productActive: false })],
    ['ROUTINE_DISABLED', input({}, { routineEnabled: false })],
    ['METADATA_INCOMPLETE', input({}, { instructionsAr: null })],
    ['STEP_INACTIVE', input({ stepActive: false })],
    ['NOT_APPROVED', input({ approved: false })],
    ['APPROVAL_STALE', input({ approvalCurrent: false })],
    ['BLOCKED_FOR_ALL_SKIN_TYPES', input({ blockedSkinTypeIds: ['oily'] })],
    ['NOT_FACE_SKINCARE', input({}, { careClass: 'BODY_CARE' })],
  ])('reports %s on its own', (reason, value) => {
    expect(routineReasons(value)).toEqual([reason]);
  });

  it('stays eligible when only some skin types are blocked, whatever the priority', () => {
    expect(routineReasons(input({ blockedSkinTypeIds: ['oily'] }, { skinTypeIds: ['oily', 'dry'] }))).toEqual([]);
    expect(routineReasons(input({ blockedSkinTypeIds: ['oily'] }, { adminPriority: 100 }))).toEqual(['BLOCKED_FOR_ALL_SKIN_TYPES']);
  });

  it('reports every reason of an untouched product, and an impossible usage configuration', () => {
    expect(routineReasons(input({ approved: false, stepActive: false }, EMPTY_STATE))).toEqual(['NOT_CLASSIFIED', 'ROUTINE_DISABLED', 'NOT_APPROVED']);
    expect(routineReasons(input({}, { usageFrequency: 'WEEKLY_LIMIT' }))).toContain('INVALID_USAGE_CONFIGURATION');
  });
});

describe('canonicalLabels', () => {
  it('replaces merged options, removes the duplicate and keeps the order', () => {
    const wrinkles = { id: 'w', code: 'WRINKLES', name: 'Wrinkles' };
    const result = canonicalLabels([{ id: 'x', code: 'AGING', name: 'Aging', canonical: wrinkles }, { id: 'a', code: 'ACNE', name: 'Acne', canonical: null }, wrinkles]);
    expect(result).toEqual([wrinkles, { id: 'a', code: 'ACNE', name: 'Acne' }]);
  });
});

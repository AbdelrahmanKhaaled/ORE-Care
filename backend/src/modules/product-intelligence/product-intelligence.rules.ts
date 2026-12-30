import type { CompatibilityEffect } from '../../generated/prisma/enums.js';
import type {
  ActiveRule,
  Completeness,
  CompatibilityOutcome,
  IntelligenceField,
  IntelligencePatch,
  IntelligenceState,
  MissingField,
  PairCompatibility,
  ProductComposition,
  RoutineIneligibilityReason,
  RuleSubject,
} from './product-intelligence.types.js';

export const EMPTY_STATE: IntelligenceState = {
  careClass: 'UNCLASSIFIED',
  routineStepId: null,
  useMorning: null,
  useEvening: null,
  usageFrequency: null,
  maxUsesPerWeek: null,
  instructionsAr: null,
  instructionsEn: null,
  applicationNotesAr: null,
  applicationNotesEn: null,
  ingredientsDeclaration: 'NOT_PROVIDED',
  ingredientsSource: null,
  allergenDeclaration: 'NOT_PROVIDED',
  sensitiveSkin: 'UNKNOWN',
  generalCare: 'UNKNOWN',
  restrictionStatus: 'NOT_REVIEWED',
  warningsAr: null,
  warningsEn: null,
  routineEnabled: false,
  recommendationEnabled: true,
  adminPriority: 0,
  skinTypeIds: [],
  skinConcernIds: [],
  beautyGoalIds: [],
  ingredients: [],
  allergens: [],
};

export const STATE_FIELDS = Object.keys(EMPTY_STATE) as IntelligenceField[];

/** Fields that do not affect safe use. Every other field invalidates an approval when it changes. */
const NON_SAFETY_FIELDS: ReadonlySet<IntelligenceField> = new Set([
  'ingredientsSource',
  'routineEnabled',
  'recommendationEnabled',
  'adminPriority',
  'skinConcernIds',
  'beautyGoalIds',
]);

/** What a template may hold. Facts that must be established per product are deliberately not copyable from one. */
export const TEMPLATE_FIELDS = [
  'careClass',
  'routineStepId',
  'useMorning',
  'useEvening',
  'usageFrequency',
  'maxUsesPerWeek',
  'instructionsAr',
  'instructionsEn',
  'applicationNotesAr',
  'applicationNotesEn',
  'adminPriority',
  'skinTypeIds',
  'skinConcernIds',
  'beautyGoalIds',
] as const satisfies readonly IntelligenceField[];

/** Extra fields copied from another product only when the admin asks for them explicitly. */
export const PRODUCT_FACT_FIELDS = [
  'ingredients',
  'ingredientsDeclaration',
  'ingredientsSource',
  'allergens',
  'allergenDeclaration',
  'sensitiveSkin',
  'generalCare',
  'restrictionStatus',
  'warningsAr',
  'warningsEn',
] as const satisfies readonly IntelligenceField[];

// -----------------------------------------------------------------------------
// Editing
// -----------------------------------------------------------------------------

export function applyPatch(state: IntelligenceState, patch: IntelligencePatch): IntelligenceState {
  const next = { ...state };
  for (const field of STATE_FIELDS) {
    if (patch[field] !== undefined) Object.assign(next, { [field]: patch[field] });
  }
  // The weekly limit only means something for WEEKLY_LIMIT, so it is dropped with the frequency it belonged to.
  if (patch.usageFrequency !== undefined && patch.maxUsesPerWeek === undefined && next.usageFrequency !== 'WEEKLY_LIMIT') {
    next.maxUsesPerWeek = null;
  }
  return next;
}

export function changedFields(before: IntelligenceState, after: IntelligenceState): IntelligenceField[] {
  return STATE_FIELDS.filter((field) => comparable(before, field) !== comparable(after, field));
}

/** True when a change can affect safe use. The ingredient order and "key" flags alone cannot. */
export function isSafetyChange(before: IntelligenceState, after: IntelligenceState): boolean {
  return changedFields(before, after).some((field) => {
    if (NON_SAFETY_FIELDS.has(field)) return false;
    if (field === 'ingredients') return idsOf(before.ingredients) !== idsOf(after.ingredients);
    return true;
  });
}

function idsOf(ingredients: IntelligenceState['ingredients']): string {
  return ingredients
    .map((i) => i.ingredientId)
    .sort()
    .join(',');
}

function comparable(state: IntelligenceState, field: IntelligenceField): string {
  const value = state[field];
  if (field === 'ingredients') return JSON.stringify(state.ingredients.map((i) => [i.ingredientId, i.isKey]));
  if (field === 'allergens') return state.allergens.map((a) => `${a.ingredientId}:${a.presence}`).sort().join(',');
  return Array.isArray(value) ? [...(value as string[])].sort().join(',') : JSON.stringify(value);
}

export function isEmptyValue(field: IntelligenceField, state: IntelligenceState): boolean {
  return comparable(state, field) === comparable(EMPTY_STATE, field);
}

export interface FieldProblem {
  path: IntelligenceField;
  message: string;
}

/** Contradictions that can never be saved, whatever the review status. Missing data is not a contradiction. */
export function findContradictions(state: IntelligenceState, allergenIngredientIds: ReadonlySet<string>): FieldProblem[] {
  const problems: FieldProblem[] = [];
  const add = (path: IntelligenceField, message: string) => problems.push({ path, message });

  if (state.usageFrequency === 'WEEKLY_LIMIT' && state.maxUsesPerWeek === null) {
    add('maxUsesPerWeek', 'Enter how many times a week the product may be used');
  }
  if (state.usageFrequency !== 'WEEKLY_LIMIT' && state.maxUsesPerWeek !== null) {
    add('maxUsesPerWeek', 'A weekly limit can only be set with the weekly limit frequency');
  }
  if (state.useMorning === false && state.useEvening === false) {
    add('useMorning', 'Choose at least one of morning and evening');
  }
  if (state.ingredientsDeclaration === 'NOT_PROVIDED' && state.ingredients.length > 0) {
    add('ingredientsDeclaration', 'Mark the ingredient list as partial or complete when ingredients are entered');
  }
  if (state.ingredientsDeclaration !== 'NOT_PROVIDED' && state.ingredients.length === 0) {
    add('ingredients', 'Add at least one ingredient or mark the list as not provided');
  }
  if (state.allergenDeclaration === 'DECLARED' && state.allergens.length === 0) {
    add('allergens', 'Add the declared allergens');
  }
  if (state.allergenDeclaration !== 'DECLARED' && state.allergens.length > 0) {
    add('allergenDeclaration', 'Allergens are listed, so the declaration must be "declared"');
  }
  if (
    state.allergenDeclaration === 'NONE_DECLARED' &&
    state.ingredients.some((i) => allergenIngredientIds.has(i.ingredientId))
  ) {
    add('allergenDeclaration', 'The ingredient list contains a known allergen');
  }
  if (state.restrictionStatus === 'HAS_RESTRICTIONS' && !state.warningsAr && !state.warningsEn) {
    add('warningsEn', 'Describe the restrictions');
  }
  if (state.restrictionStatus !== 'HAS_RESTRICTIONS' && (state.warningsAr || state.warningsEn)) {
    add('restrictionStatus', 'Warnings are entered, so the product must be marked as having restrictions');
  }
  if (state.routineEnabled && state.careClass !== 'FACE_SKINCARE') {
    add('routineEnabled', 'Only face skincare products can be used in routines');
  }
  return problems;
}

// -----------------------------------------------------------------------------
// Completeness: how much was filled in. Says nothing about review or eligibility.
// -----------------------------------------------------------------------------

export function computeCompleteness(state: IntelligenceState): Completeness {
  const classified = state.careClass !== 'UNCLASSIFIED';
  const face = state.careClass === 'FACE_SKINCARE';

  const routineChecks: Array<[MissingField, boolean]> = [
    ['CLASSIFICATION', classified],
    ['ROUTINE_STEP', state.routineStepId !== null],
    ['USAGE_PERIOD', state.useMorning !== null && state.useEvening !== null && (state.useMorning || state.useEvening)],
    ['USAGE_FREQUENCY', state.usageFrequency !== null],
    ['INSTRUCTIONS_AR', state.instructionsAr !== null],
    ['INSTRUCTIONS_EN', state.instructionsEn !== null],
    ['INGREDIENTS', state.ingredientsDeclaration === 'COMPLETE' && state.ingredients.length > 0],
    ['ALLERGENS', state.allergenDeclaration !== 'NOT_PROVIDED'],
    ['SKIN_TYPES', state.skinTypeIds.length > 0],
    ['SENSITIVE_SKIN', state.sensitiveSkin !== 'UNKNOWN'],
    [
      'RESTRICTIONS',
      state.restrictionStatus === 'NONE' ||
        (state.restrictionStatus === 'HAS_RESTRICTIONS' && state.warningsAr !== null && state.warningsEn !== null),
    ],
  ];
  const recommendationChecks: Array<[MissingField, boolean]> = [['CLASSIFICATION', classified]];
  if (face || !classified) {
    recommendationChecks.push(
      ['SKIN_TYPES', state.skinTypeIds.length > 0],
      ['CONCERNS_OR_GOALS', state.skinConcernIds.length > 0 || state.beautyGoalIds.length > 0],
    );
  }

  const routine = face || !classified ? summarize(routineChecks) : { percent: null, missing: [] };
  const recommendation = summarize(recommendationChecks);
  return { routine, recommendation, missing: [...new Set([...routine.missing, ...recommendation.missing])] };
}

function summarize(checks: Array<[MissingField, boolean]>) {
  const missing = checks.filter(([, done]) => !done).map(([field]) => field);
  return { percent: Math.floor(((checks.length - missing.length) / checks.length) * 100), missing };
}

/** Stored form of the missing fields: ",A,B," so one code can be matched exactly with a LIKE. */
export function encodeMissing(missing: readonly MissingField[]): string {
  return missing.length === 0 ? '' : `,${missing.join(',')},`;
}

// -----------------------------------------------------------------------------
// Compatibility
// -----------------------------------------------------------------------------

const EFFECT_RANK: Record<CompatibilityEffect, number> = { ALLOW: 1, WARN: 2, BLOCK: 3 };

/** BLOCK > WARN > ALLOW > UNKNOWN. No score, priority or weight can change this order. */
export function strongestEffect(effects: readonly CompatibilityOutcome[]): CompatibilityOutcome {
  return effects.reduce<CompatibilityOutcome>((strongest, effect) => {
    if (effect === 'UNKNOWN') return strongest;
    return strongest === 'UNKNOWN' || EFFECT_RANK[effect] > EFFECT_RANK[strongest] ? effect : strongest;
  }, 'UNKNOWN');
}

/** Whether the product has the ingredient, or an ingredient of the group. */
export function productContains(product: ProductComposition, subject: RuleSubject): boolean {
  return subject.type === 'INGREDIENT' ? product.ingredientIds.has(subject.id) : product.groupIds.has(subject.id);
}

/** Whether a rule says anything about this product, on either side. */
export function concernsProduct(product: ProductComposition, rule: ActiveRule): boolean {
  return productContains(product, rule.left) || (rule.right !== null && productContains(product, rule.right));
}

/** Resolves the approved rules between two products. The result is the same whichever product comes first. */
export function resolvePair(a: ProductComposition, b: ProductComposition, rules: readonly ActiveRule[]): PairCompatibility {
  const matching = rules.filter(
    ({ scope, left, right }) =>
      scope !== 'SKIN_TYPE' &&
      right !== null &&
      ((productContains(a, left) && productContains(b, right)) || (productContains(b, left) && productContains(a, right))),
  );
  const effectsOf = (scope: ActiveRule['scope']) => matching.filter((r) => r.scope === scope).map((r) => r.effect);
  const sameRoutine = strongestEffect(effectsOf('SAME_ROUTINE'));
  return {
    sameRoutine,
    // Two products that may not share a day may not share a morning either.
    samePeriod: strongestEffect([sameRoutine, ...effectsOf('SAME_PERIOD')]),
    ruleIds: matching.map((r) => r.id),
  };
}

export function blockedSkinTypes(product: ProductComposition, rules: readonly ActiveRule[]): string[] {
  const blocked = rules
    .filter((r) => r.scope === 'SKIN_TYPE' && r.effect === 'BLOCK' && r.skinTypeId !== null && productContains(product, r.left))
    .map((r) => r.skinTypeId as string);
  return [...new Set(blocked)];
}

/** One key per scope and pair, whichever way round the pair is entered. */
export function rulePairKey(scope: ActiveRule['scope'], left: RuleSubject, right: RuleSubject | null, skinTypeId: string | null): string {
  const key = (subject: RuleSubject) => `${subject.type}:${subject.id}`;
  const sides = right ? [key(left), key(right)].sort() : [key(left), `SKIN_TYPE:${skinTypeId}`];
  return [scope, ...sides].join('|');
}

/**
 * A product that is blocked for a whole routine cannot be allowed (or only warned about) inside one period of it.
 * The reverse, blocked in one period but allowed in the routine, is meaningful: use one in the morning, one at night.
 */
export function contradictsOtherScope(
  scope: ActiveRule['scope'],
  effect: CompatibilityEffect,
  other: { scope: ActiveRule['scope']; effect: CompatibilityEffect },
): boolean {
  const [routine, period] =
    scope === 'SAME_ROUTINE' ? [effect, other.effect] : scope === 'SAME_PERIOD' ? [other.effect, effect] : [null, null];
  return routine === 'BLOCK' && period !== 'BLOCK' && other.scope !== scope;
}

// -----------------------------------------------------------------------------
// Routine eligibility
// -----------------------------------------------------------------------------

export interface EligibilityInput {
  productActive: boolean;
  state: IntelligenceState;
  completeness: Completeness;
  stepActive: boolean;
  approved: boolean;
  approvalCurrent: boolean;
  blockedSkinTypeIds: readonly string[];
}

/**
 * Whether a product may be considered for routines at all. Reports every reason, not just the first. It does not look
 * at the customer, stock, budget or combinations with other products: those belong to routine generation.
 */
export function routineReasons(input: EligibilityInput): RoutineIneligibilityReason[] {
  const { state, completeness } = input;
  const reasons: RoutineIneligibilityReason[] = [];
  if (!input.productActive) reasons.push('PRODUCT_INACTIVE');
  if (state.careClass === 'UNCLASSIFIED') reasons.push('NOT_CLASSIFIED');
  else if (state.careClass !== 'FACE_SKINCARE') reasons.push('NOT_FACE_SKINCARE');
  if (!state.routineEnabled) reasons.push('ROUTINE_DISABLED');
  if (state.careClass === 'FACE_SKINCARE' && completeness.missing.length > 0) reasons.push('METADATA_INCOMPLETE');
  if (
    (state.useMorning === false && state.useEvening === false) ||
    (state.usageFrequency === 'WEEKLY_LIMIT') !== (state.maxUsesPerWeek !== null)
  ) {
    reasons.push('INVALID_USAGE_CONFIGURATION');
  }
  if (state.routineStepId !== null && !input.stepActive) reasons.push('STEP_INACTIVE');
  if (!input.approved) reasons.push('NOT_APPROVED');
  else if (!input.approvalCurrent) reasons.push('APPROVAL_STALE');
  if (state.skinTypeIds.length > 0 && state.skinTypeIds.every((id) => input.blockedSkinTypeIds.includes(id))) {
    reasons.push('BLOCKED_FOR_ALL_SKIN_TYPES');
  }
  return reasons;
}

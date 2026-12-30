import type { IntelligenceState, RoutineIntelligence } from '../product-intelligence/product-intelligence.types.js';
import type { SkinProfileContext } from '../skin-profile/skin-profile-context.service.js';

/**
 * Whether a product may be chosen for one customer personally. This is about choosing on someone's behalf, not about buying:
 * a product refused here stays in the catalogue, in search and in the sections that are the same for everyone.
 *
 * Nothing here is scored, and no score can bring a refused product back.
 */
export type PersonalExclusion =
  | 'PRODUCT_UNAVAILABLE'
  | 'RECOMMENDATION_DISABLED'
  | 'NOT_CLASSIFIED'
  | 'DATA_NOT_APPROVED'
  | 'ALLERGY_INFORMATION_INSUFFICIENT'
  | 'CONTAINS_DECLARED_ALLERGEN'
  | 'ALLERGENS_NOT_KNOWN'
  | 'SKIN_TYPE_NOT_SUITABLE'
  | 'NOT_FOR_SENSITIVE_SKIN'
  | 'GENERAL_CARE_NOT_CONFIRMED';

/** Reasons of the routine rules that mean the safety data cannot be relied on. Being switched off for routines is not one. */
const UNRELIABLE = new Set(['METADATA_INCOMPLETE', 'NOT_APPROVED', 'APPROVAL_STALE']);

/**
 * `context` is null for a customer without a skin profile, or whose answers may not be used. Their age is then unknown, so
 * skin and body care must be confirmed for general care, and nothing is said about their skin.
 */
export function personalExclusions(
  product: Pick<RoutineIntelligence, 'reasons' | 'state' | 'blockedSkinTypeIds'>,
  context: SkinProfileContext | null,
  activeSkinTypeIds: readonly string[],
): PersonalExclusion[] {
  const { state } = product;
  const reasons = new Set<PersonalExclusion>();
  if (product.reasons.some((reason) => reason === 'PRODUCT_INACTIVE' || reason === 'PRODUCT_NOT_FOUND')) reasons.add('PRODUCT_UNAVAILABLE');
  if (!state.recommendationEnabled) reasons.add('RECOMMENDATION_DISABLED');
  // It might be a strong treatment: until someone has said what it is, it is not chosen for anybody.
  if (state.careClass === 'UNCLASSIFIED') reasons.add('NOT_CLASSIFIED');

  if (context?.allergies.blocksAutomaticSelection) reasons.add('ALLERGY_INFORMATION_INSUFFICIENT');
  const declared = context?.allergies.ingredientIds ?? [];
  if (containsAny(state, declared)) reasons.add('CONTAINS_DECLARED_ALLERGEN');
  else if (declared.length > 0 && (state.ingredientsDeclaration !== 'COMPLETE' || state.allergenDeclaration === 'NOT_PROVIDED')) reasons.add('ALLERGENS_NOT_KNOWN');

  const generalCareOnly = context === null || context.carePath === 'GENERAL_CARE';
  const isSkincare = state.careClass === 'FACE_SKINCARE' || state.careClass === 'BODY_CARE';
  if (isSkincare && product.reasons.some((reason) => UNRELIABLE.has(reason))) reasons.add('DATA_NOT_APPROVED');
  if (generalCareOnly && (isSkincare ? state.generalCare !== 'SUITABLE' : state.generalCare === 'NOT_SUITABLE')) reasons.add('GENERAL_CARE_NOT_CONFIRMED');

  if (context && state.careClass === 'FACE_SKINCARE') {
    if (!suitsSkinType(product, context, activeSkinTypeIds)) reasons.add('SKIN_TYPE_NOT_SUITABLE');
    if (state.sensitiveSkin !== 'SUITABLE' && context.sensitivity.value !== 'LOW') reasons.add('NOT_FOR_SENSITIVE_SKIN');
  }
  return [...reasons];
}

export const containsAny = (state: Pick<IntelligenceState, 'ingredients' | 'allergens'>, ingredientIds: readonly string[]) =>
  ingredientIds.length > 0 && (state.ingredients.some((i) => ingredientIds.includes(i.ingredientId)) || state.allergens.some((a) => ingredientIds.includes(a.ingredientId)));

function suitsSkinType({ state, blockedSkinTypeIds }: Pick<RoutineIntelligence, 'state' | 'blockedSkinTypeIds'>, context: SkinProfileContext, activeSkinTypeIds: readonly string[]) {
  const suits = (id: string) => state.skinTypeIds.includes(id) && !blockedSkinTypeIds.includes(id);
  return context.skinType.value ? suits(context.skinType.value.id) : activeSkinTypeIds.length > 0 && activeSkinTypeIds.every(suits);
}

export type ProfileReason = 'MATCHES_SKIN_TYPE' | 'SUPPORTS_CONCERN' | 'SUPPORTS_GOAL';

const PROFILE_WEIGHTS = { skinType: 45, concerns: 35, goals: 20 } as const;

/**
 * How well approved face skincare fits the customer's answers, 0 to 1. Other products get 0 and no reason: their data says
 * nothing about skin. Answers the customer did not give are left out for every product alike.
 */
export function profileMatch({ state }: Pick<RoutineIntelligence, 'state'>, context: SkinProfileContext, activeSkinTypeCount: number): { value: number; reasons: ProfileReason[] } {
  if (state.careClass !== 'FACE_SKINCARE') return { value: 0, reasons: [] };
  const reasons: ProfileReason[] = [];
  let total = 0;
  let asked = 0;
  if (context.skinType.value) {
    asked += PROFILE_WEIGHTS.skinType;
    // A product for a few skin types says more than one that is tagged for all of them.
    total += PROFILE_WEIGHTS.skinType * (state.skinTypeIds.length <= 2 ? 1 : state.skinTypeIds.length < activeSkinTypeCount ? 0.8 : 0.6);
    reasons.push('MATCHES_SKIN_TYPE');
  }
  const part = (wanted: ReadonlyArray<{ id: string }>, has: readonly string[], weight: number, reason: ProfileReason) => {
    if (wanted.length === 0) return;
    asked += weight;
    const matched = wanted.filter(({ id }) => has.includes(id)).length;
    total += (weight * matched) / wanted.length;
    if (matched > 0) reasons.push(reason);
  };
  part(context.concerns.values, state.skinConcernIds, PROFILE_WEIGHTS.concerns, 'SUPPORTS_CONCERN');
  part(context.goals.values, state.beautyGoalIds, PROFILE_WEIGHTS.goals, 'SUPPORTS_GOAL');
  return { value: asked === 0 ? 0 : total / asked, reasons };
}

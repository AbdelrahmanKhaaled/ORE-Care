import type { ActiveRule, IntelligenceState } from '@/modules/product-intelligence/product-intelligence.types.js';
import { EMPTY_STATE } from '@/modules/product-intelligence/product-intelligence.rules.js';
import type { SkinProfileContext } from '@/modules/skin-profile/skin-profile-context.service.js';
import type { Candidate } from '@/modules/skin-routine/routine-engine.js';
import type { RoutineSlot, StepDefinition } from '@/modules/skin-routine/routine-template.js';

/** Synthetic data only: no product, ingredient or customer here is real. */
export const SKIN_TYPES = ['type-a', 'type-b', 'type-c'];

const step = (code: string, sortOrder: number, defaultMorning: boolean, defaultEvening: boolean, isCore: boolean): StepDefinition =>
  ({ id: `step-${code}`, code, nameEn: code, nameAr: code, sortOrder, defaultMorning, defaultEvening, isCore, isActive: true });

/** The same steps the seed creates. */
export const STEPS: StepDefinition[] = [
  step('CLEANSER', 10, true, true, true),
  step('TONER', 20, true, true, false),
  step('SERUM', 30, true, true, false),
  step('TREATMENT', 40, false, true, false),
  step('MOISTURIZER', 50, true, true, true),
  step('SUNSCREEN', 60, true, false, true),
];

export interface CandidateOptions extends Partial<Omit<Candidate, 'productId' | 'intelligence'>> {
  step?: string;
  state?: Partial<IntelligenceState>;
  groups?: string[];
  ingredients?: string[];
  reasons?: Candidate['intelligence']['reasons'];
  blockedSkinTypeIds?: string[];
  safetyVersion?: number;
}

/** An approved daily product for every skin type, with its own ingredient group (`g:<id>`), unless told otherwise. */
export function candidate(productId: string, options: CandidateOptions = {}): Candidate {
  const { step: code = 'CLEANSER', state, groups = [`g:${productId}`], ingredients = [], reasons = [], blockedSkinTypeIds = [], safetyVersion = 1, ...rest } = options;
  return {
    productId,
    priceCents: 1000,
    inStock: true,
    owned: null,
    ...rest,
    intelligence: {
      productId,
      eligible: reasons.length === 0,
      reasons,
      blockedSkinTypeIds,
      version: 1,
      safetyVersion,
      step: { id: `step-${code}`, code },
      composition: { ingredientIds: new Set(ingredients), groupIds: new Set(groups) },
      state: {
        ...EMPTY_STATE,
        careClass: 'FACE_SKINCARE',
        routineStepId: `step-${code}`,
        useMorning: true,
        useEvening: true,
        usageFrequency: 'DAILY',
        sensitiveSkin: 'SUITABLE',
        generalCare: 'SUITABLE',
        skinTypeIds: SKIN_TYPES,
        ingredients: ingredients.map((ingredientId) => ({ ingredientId })) as IntelligenceState['ingredients'],
        ...state,
      },
    },
  };
}

export const rule = (left: string, right: string, effect: ActiveRule['effect'], scope: ActiveRule['scope'] = 'SAME_ROUTINE'): ActiveRule => ({
  id: `${scope}:${left}:${right}`, scope, effect, left: { type: 'GROUP', id: left }, right: { type: 'GROUP', id: right }, skinTypeId: null, reasonEn: `${left} with ${right}`, reasonAr: null,
});

export const skinTypeRule = (group: string, skinTypeId: string, effect: ActiveRule['effect']): ActiveRule => ({
  id: `SKIN_TYPE:${group}:${skinTypeId}`, scope: 'SKIN_TYPE', effect, left: { type: 'GROUP', id: group }, right: null, skinTypeId, reasonEn: `${group} for ${skinTypeId}`, reasonAr: null,
});

/** ALLOW for every pair of products, unless listed in `except`. */
export function allowAll(products: readonly Candidate[], except: Record<string, ActiveRule['effect'] | null> = {}): ActiveRule[] {
  const ids = [...new Set(products.map((p) => p.productId))].sort();
  return ids.flatMap((a, i) =>
    ids.slice(i + 1).flatMap((b) => {
      const effect = `${a}|${b}` in except ? except[`${a}|${b}`]! : 'ALLOW';
      return effect === null ? [] : [rule(`g:${a}`, `g:${b}`, effect)];
    }),
  );
}

const label = (id: string) => ({ id, code: id, name: id, nameEn: id, nameAr: id });

export interface ContextOptions extends Partial<Omit<SkinProfileContext, 'skinType' | 'sensitivity' | 'concerns' | 'goals' | 'allergies' | 'preferences'>> {
  skinType?: string | null;
  sensitivity?: 'LOW' | 'MODERATE' | 'HIGH' | null;
  concerns?: string[];
  goals?: string[];
  allergies?: Partial<SkinProfileContext['allergies']>;
  preferences?: Partial<SkinProfileContext['preferences']>;
}

/** An adult with a complete profile who gave permission. */
export function context(options: ContextOptions = {}): SkinProfileContext {
  const { skinType = 'type-a', sensitivity = 'LOW', concerns = [], goals = [], allergies, preferences, ...rest } = options;
  const list = (ids: string[]) => ({ status: ids.length > 0 ? ('SELECTED' as const) : ('NONE' as const), values: ids.map(label) });
  return {
    profileVersion: 1,
    questionnaireVersion: 1,
    missing: [],
    personalization: { status: 'GRANTED', allowed: true, neverAsked: false },
    ageRange: 'AGE_25_35',
    carePath: 'STANDARD',
    skinType: skinType === null ? { status: 'UNKNOWN', value: null } : { status: 'SELECTED', value: label(skinType) },
    sensitivity: sensitivity === null ? { status: 'UNKNOWN', value: null } : { status: 'SELECTED', value: sensitivity },
    concerns: list(concerns),
    goals: list(goals),
    allergies: { status: 'NONE', ingredientIds: [], hasUnlisted: false, blocksAutomaticSelection: false, ...allergies },
    preferences: { currentRoutine: null, routineComplexity: null, textures: null, fragrance: null, productPreference: null, budget: null, ...preferences },
    schedule: { morningTime: null, eveningTime: null, timezone: null },
    ownedProducts: [],
    ...rest,
  };
}

export const slot = (code: string, period: RoutineSlot['period'] = 'MORNING', required = true, order = 1): RoutineSlot =>
  ({ code, period, required, order, definition: STEPS.find((s) => s.code === code)! });

/** Repeatable pseudo-random numbers, so a failure can be reproduced from its seed. */
export function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

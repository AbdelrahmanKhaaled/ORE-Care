import type { RecommendationConfig } from './recommendation-settings.js';

export type Signal = keyof RecommendationConfig['weights'];
/** Every value is 0 to 1. */
export type SignalValues = Record<Signal, number>;

/**
 * The weights for one customer, together 100.
 *
 * A signal that is missing for the customer (no skin profile, no activity) says nothing about any product, so its weight is
 * shared among the others in proportion. The administrator's priority is never one of them: it keeps its configured share,
 * so an unknown customer is not shown what the store wants to sell. A signal that is missing for one product only is 0 for
 * that product and its weight stays, so a product with little data never looks better than a well-described one.
 */
export function effectiveWeights(weights: RecommendationConfig['weights'], available: Record<Exclude<Signal, 'priority'>, boolean>): RecommendationConfig['weights'] {
  const open = (['profile', 'similarity', 'behaviour', 'popularity'] as const).filter((signal) => available[signal]);
  const base = open.reduce((sum, signal) => sum + weights[signal], 0);
  const share = (signal: (typeof open)[number]) => (base > 0 && available[signal] ? (weights[signal] * (100 - weights.priority)) / base : 0);
  return { profile: share('profile'), similarity: share('similarity'), behaviour: share('behaviour'), popularity: share('popularity'), priority: weights.priority };
}

/** 0 to 100. Orders products; it is not a match percentage and is never sent to customers. */
export const totalScore = (weights: RecommendationConfig['weights'], values: SignalValues): number =>
  Math.round((Object.keys(weights) as Signal[]).reduce((sum, signal) => sum + weights[signal] * values[signal], 0) * 1000) / 1000;

/** Best first; the ID decides a tie, so the order never depends on how the products were read. */
export const byScore = <T extends { id: string; score: number }>(a: T, b: T) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export interface DiversityTraits {
  id: string;
  brandId: string | null;
  categoryIds: readonly string[];
}

/** At most this share of a section comes from one brand or one category, while others are left to choose from. */
const BRAND_SHARE = 0.4;
const CATEGORY_SHARE = 0.5;

/** Takes the best products in order but passes over a brand or category that already has its share, then fills up with those. */
export function diversify<T extends DiversityTraits>(ranked: readonly T[], limit: number): T[] {
  const maxBrand = Math.max(1, Math.ceil(limit * BRAND_SHARE));
  const maxCategory = Math.max(1, Math.ceil(limit * CATEGORY_SHARE));
  const brands = new Map<string, number>();
  const categories = new Map<string, number>();
  const chosen: T[] = [];
  const passed: T[] = [];
  for (const item of ranked) {
    if (chosen.length === limit) break;
    // The first category is the one shown with the product.
    const category = item.categoryIds[0];
    const full = (item.brandId !== null && (brands.get(item.brandId) ?? 0) >= maxBrand) || (category !== undefined && (categories.get(category) ?? 0) >= maxCategory);
    if (full) {
      passed.push(item);
      continue;
    }
    chosen.push(item);
    if (item.brandId !== null) brands.set(item.brandId, (brands.get(item.brandId) ?? 0) + 1);
    if (category !== undefined) categories.set(category, (categories.get(category) ?? 0) + 1);
  }
  return [...chosen, ...passed.slice(0, limit - chosen.length)];
}

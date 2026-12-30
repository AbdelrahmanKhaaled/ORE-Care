/**
 * How alike two products are, from catalogue data that exists. Pure and symmetric in what it compares, but measured from the
 * first product: only what is known about it counts, and what is unknown about the other one earns nothing.
 *
 * Ingredients are not compared: most products have no verified list, and an invented likeness would read as advice.
 */
export interface ProductTraits {
  id: string;
  brandId: string | null;
  categoryIds: readonly string[];
  /** Step of a face routine, for classified products. */
  stepId: string | null;
  careClass: string;
  concernIds: readonly string[];
  goalIds: readonly string[];
  skinTypeIds: readonly string[];
  priceCents: number;
}

export const SIMILARITY_WEIGHTS = { category: 35, step: 20, concerns: 15, price: 10, brand: 10, skinTypes: 5, goals: 5 } as const;

/** Shared items of all items together, 0 to 1. */
const overlap = (a: readonly string[], b: readonly string[]) => {
  const other = new Set(b);
  const shared = new Set(a.filter((item) => other.has(item))).size;
  return shared === 0 ? 0 : shared / new Set([...a, ...b]).size;
};

export function similarity(of: ProductTraits, to: ProductTraits): number {
  const parts: Array<[keyof typeof SIMILARITY_WEIGHTS, number | null]> = [
    ['category', of.categoryIds.length === 0 ? null : overlap(of.categoryIds, to.categoryIds)],
    ['step', of.stepId === null ? null : Number(of.stepId === to.stepId)],
    ['concerns', of.concernIds.length === 0 ? null : overlap(of.concernIds, to.concernIds)],
    ['price', of.priceCents <= 0 ? null : to.priceCents <= 0 ? 0 : Math.min(of.priceCents, to.priceCents) / Math.max(of.priceCents, to.priceCents)],
    ['brand', of.brandId === null ? null : Number(of.brandId === to.brandId)],
    ['skinTypes', of.skinTypeIds.length === 0 ? null : overlap(of.skinTypeIds, to.skinTypeIds)],
    ['goals', of.goalIds.length === 0 ? null : overlap(of.goalIds, to.goalIds)],
  ];
  let total = 0;
  let known = 0;
  for (const [part, value] of parts) {
    if (value === null) continue;
    known += SIMILARITY_WEIGHTS[part];
    total += SIMILARITY_WEIGHTS[part] * value;
  }
  return known === 0 ? 0 : total / known;
}

/**
 * Whether one product could take the place of the other. A serum and a cleanser of one brand are alike in many ways but do
 * not replace each other: with both steps known the step decides, otherwise a shared category does.
 */
export function isSubstitute(a: ProductTraits, b: ProductTraits): boolean {
  if (a.id === b.id) return false;
  if (a.careClass !== 'UNCLASSIFIED' && b.careClass !== 'UNCLASSIFIED' && a.careClass !== b.careClass) return false;
  if (a.stepId !== null && b.stepId !== null) return a.stepId === b.stepId;
  return a.categoryIds.some((id) => b.categoryIds.includes(id));
}

import { describe, expect, it } from 'vitest';

import type { RoutineIntelligence } from '@/modules/product-intelligence/product-intelligence.types.js';
import { EMPTY_STATE } from '@/modules/product-intelligence/product-intelligence.rules.js';
import { groupInterest, MAX_INTEREST, normalise, productInterest, type ProductActivity } from '@/modules/recommendations/interest.js';
import { personalExclusions, profileMatch } from '@/modules/recommendations/personal-eligibility.js';
import { byScore, diversify, effectiveWeights, totalScore } from '@/modules/recommendations/ranking.js';
import { RecommendationContexts } from '@/modules/recommendations/recommendation-context.js';
import { DEFAULT_CONFIG, recommendationConfigSchema, SECTIONS } from '@/modules/recommendations/recommendation-settings.js';
import { noteOf, titleOf } from '@/modules/recommendations/recommendation-texts.js';
import { recommendationEventsSchema } from '@/modules/recommendations/recommendations.validation.js';
import { PairCounter, popularityScore } from '@/modules/recommendations/refresh.service.js';
import { isSubstitute, similarity, type ProductTraits } from '@/modules/recommendations/similarity.js';
import type { SkinProfileContext } from '@/modules/skin-profile/skin-profile-context.service.js';

const NOW = new Date('2027-01-31T12:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const interest = (activity: Omit<ProductActivity, 'productId'>, config = DEFAULT_CONFIG) => productInterest({ productId: 'p', ...activity }, config, NOW);

describe('interest', () => {
  it.each([
    ['a purchase today', { purchasedAt: NOW }, 10],
    ['in the cart today', { inCartAt: NOW }, 7],
    ['on the wishlist today', { wishlistedAt: NOW }, 6],
    ['two visits', { views: { count: 2, lastAt: NOW } }, 3],
    ['opened from search', { searchedAt: NOW }, 2],
    ['one visit', { views: { count: 1, lastAt: NOW } }, 1],
    ['a good rating alone', { rating: { stars: 5, at: NOW } }, 5],
    ['an average rating', { rating: { stars: 3, at: NOW } }, 0],
    // Half of the points are left after each half-life: 14, 30 and 120 days.
    ['one visit two weeks ago', { views: { count: 1, lastAt: ago(14) } }, 0.5],
    ['a wishlist entry of two months ago', { wishlistedAt: ago(60) }, 1.5],
    ['a purchase 120 days ago', { purchasedAt: ago(120) }, 5],
  ])('%s', (_name, activity, points) => {
    expect(interest(activity).value).toBeCloseTo(points, 6);
  });

  it('counts one product once, by its strongest signal; a good rating adds, up to the limit', () => {
    const everything = { views: { count: 40, lastAt: NOW }, searchedAt: NOW, wishlistedAt: NOW, inCartAt: NOW, purchasedAt: NOW };
    expect(interest(everything).value).toBe(10);
    expect(interest({ ...everything, rating: { stars: 5, at: NOW } }).value).toBe(MAX_INTEREST);
    // An old purchase weighs less than today's cart, so the cart decides.
    expect(interest({ purchasedAt: ago(240), inCartAt: NOW }).value).toBe(7);
  });

  it('rejects a product that was rated badly or dismissed, and forgets a dismissal after its time', () => {
    expect(interest({ purchasedAt: NOW, rating: { stars: 2, at: NOW } })).toMatchObject({ value: 0, rejected: true, purchased: true, dislike: -4 });
    expect(interest({ purchasedAt: NOW, notInterestedAt: ago(179) })).toMatchObject({ value: 0, rejected: true });
    expect(interest({ purchasedAt: NOW, notInterestedAt: ago(181) })).toMatchObject({ value: 10, rejected: false, dislike: 0 });
  });

  it('lowers a category a little for one dislike, never below zero, and one dislike never outweighs a purchase', () => {
    const groups = (list: ProductActivity[]) => groupInterest(list.map((a) => productInterest(a, DEFAULT_CONFIG, NOW)), () => ['serums']).get('serums')!;
    const bought = { productId: 'a', purchasedAt: NOW };
    const disliked = { productId: 'b', notInterestedAt: NOW };
    expect(groups([bought])).toBeCloseTo(normalise(10));
    expect(groups([bought, disliked])).toBeCloseTo(normalise(6));
    expect(groups([disliked])).toBe(0);
  });

  it('is limited, however active the customer is, and does not trust a date in the future', () => {
    expect(normalise(10_000)).toBeLessThanOrEqual(1);
    expect(normalise(-5)).toBe(0);
    expect(interest({ purchasedAt: ago(-400) }).value).toBe(10);
  });
});

describe('similarity', () => {
  const base: ProductTraits = { id: 'a', brandId: 'b1', categoryIds: ['serums'], stepId: 'SERUM', careClass: 'FACE_SKINCARE', concernIds: ['acne'], goalIds: ['glow'], skinTypeIds: ['oily'], priceCents: 10_000 };
  const other = (over: Partial<ProductTraits> = {}): ProductTraits => ({ ...base, id: 'z', ...over });

  it('is 1 for the same traits and falls with every difference', () => {
    expect(similarity(base, other())).toBeCloseTo(1);
    // Category 35, step 20, concerns 15, price 10, brand 10, skin types 5, goals 5.
    expect(similarity(base, other({ brandId: 'b2' }))).toBeCloseTo(0.9);
    expect(similarity(base, other({ priceCents: 5_000 }))).toBeCloseTo(0.95);
    expect(similarity(base, other({ categoryIds: ['creams'], stepId: 'MOISTURIZER' }))).toBeCloseTo(0.45);
    expect(similarity(base, other({ concernIds: ['acne', 'pores'] }))).toBeCloseTo(0.925);
  });

  it('compares only what is known about the first product and gives nothing for what is unknown about the second', () => {
    const bare: ProductTraits = { ...base, brandId: null, stepId: null, concernIds: [], goalIds: [], skinTypeIds: [], priceCents: 0 };
    expect(similarity(bare, other())).toBe(1);
    expect(similarity(base, { ...bare, id: 'z' })).toBeCloseTo(0.35);
    expect(similarity({ ...bare, categoryIds: [] }, other())).toBe(0);
  });

  it('knows what can replace a product', () => {
    expect(isSubstitute(base, other())).toBe(true);
    expect(isSubstitute(base, base)).toBe(false);
    expect(isSubstitute(base, other({ stepId: 'CLEANSER' }))).toBe(false);
    // Without a step the category decides; a hair product is never a substitute for a face product.
    expect(isSubstitute(base, other({ stepId: null, careClass: 'UNCLASSIFIED' }))).toBe(true);
    expect(isSubstitute(base, other({ stepId: null, careClass: 'HAIR_CARE' }))).toBe(false);
  });
});

describe('ranking', () => {
  const all = { profile: true, similarity: true, behaviour: true, popularity: true };
  const { weights } = DEFAULT_CONFIG;

  it('follows the worked example', () => {
    // 35 x 0.8 + 25 x 0.4 + 20 x 0.5 + 10 x 0.6 + 10 x 0.2
    expect(totalScore(effectiveWeights(weights, all), { profile: 0.8, similarity: 0.4, behaviour: 0.5, popularity: 0.6, priority: 0.2 })).toBe(56);
  });

  it('shares the weight of a missing signal without ever giving it to the admin priority', () => {
    const cold = effectiveWeights(weights, { ...all, similarity: false, behaviour: false });
    expect(cold).toEqual({ profile: 70, similarity: 0, behaviour: 0, popularity: 20, priority: 10 });
    for (const profile of [true, false]) for (const similarity of [true, false]) for (const behaviour of [true, false]) {
      const result = effectiveWeights(weights, { profile, similarity, behaviour, popularity: true });
      expect(Object.values(result).reduce((a, b) => a + b)).toBeCloseTo(100);
      expect(result.priority).toBe(10);
    }
  });

  it('never lets the priority lift a product by more than its share', () => {
    const w = effectiveWeights(weights, all);
    const none = { profile: 0.5, similarity: 0.5, behaviour: 0.5, popularity: 0.5, priority: 0 };
    expect(totalScore(w, { ...none, priority: 1 }) - totalScore(w, none)).toBe(10);
  });

  it('has one order for equal scores, whatever order the products arrive in', () => {
    const items = [{ id: 'c', score: 1 }, { id: 'a', score: 1 }, { id: 'b', score: 2 }];
    expect([...items].sort(byScore).map((i) => i.id)).toEqual(['b', 'a', 'c']);
    expect([...items].reverse().sort(byScore).map((i) => i.id)).toEqual(['b', 'a', 'c']);
  });

  it('spreads brands and categories but rather repeats one than leaves places empty', () => {
    const item = (id: string, brandId: string, category: string) => ({ id, brandId, categoryIds: [category] });
    const oneBrand = Array.from({ length: 6 }, (_, i) => item(`x${i}`, 'x', `c${i}`));
    const ranked = [...oneBrand, item('y1', 'y', 'c7'), item('z1', 'z', 'c8'), item('w1', 'w', 'c9')];
    // At most 40 % of five from one brand while others are left.
    expect(diversify(ranked, 5).map((i) => i.id)).toEqual(['x0', 'x1', 'y1', 'z1', 'w1']);
    expect(diversify(oneBrand, 5).map((i) => i.id)).toEqual(['x0', 'x1', 'x2', 'x3', 'x4']);
    expect(diversify(ranked, 1)).toHaveLength(1);
  });
});

describe('personal eligibility', () => {
  const product = (state: object = {}, reasons: string[] = []): RoutineIntelligence =>
    ({
      reasons, blockedSkinTypeIds: [],
      state: {
        ...EMPTY_STATE, careClass: 'FACE_SKINCARE', recommendationEnabled: true, sensitiveSkin: 'SUITABLE', generalCare: 'SUITABLE', skinTypeIds: ['oily', 'dry'], skinConcernIds: ['acne'], beautyGoalIds: ['glow'],
        ingredientsDeclaration: 'COMPLETE', allergenDeclaration: 'NONE_DECLARED', ingredients: [{ ingredientId: 'water', isKey: false }], allergens: [], ...state,
      },
    }) as unknown as RoutineIntelligence;
  const label = (id: string) => ({ id, code: id, name: id, nameEn: id, nameAr: id });
  const customer = (over: object = {}) =>
    ({
      carePath: 'STANDARD', skinType: { status: 'SELECTED', value: label('oily') }, sensitivity: { status: 'SELECTED', value: 'LOW' }, concerns: { status: 'SELECTED', values: [label('acne')] }, goals: { status: 'NONE', values: [] },
      allergies: { status: 'NONE', ingredientIds: [], hasUnlisted: false, blocksAutomaticSelection: false }, ...over,
    }) as unknown as SkinProfileContext;
  const allergic = (ingredientIds: string[], blocks = false) => customer({ allergies: { status: 'SELECTED', ingredientIds, hasUnlisted: blocks, blocksAutomaticSelection: blocks } });
  const check = (data: RoutineIntelligence, who: SkinProfileContext | null) => personalExclusions(data, who, ['oily', 'dry']);

  it('accepts approved face skincare that fits', () => expect(check(product(), customer())).toEqual([]));
  it.each([
    ['not on sale', product({}, ['PRODUCT_INACTIVE']), customer(), 'PRODUCT_UNAVAILABLE'],
    ['switched off', product({ recommendationEnabled: false }), customer(), 'RECOMMENDATION_DISABLED'],
    ['not classified', product({ careClass: 'UNCLASSIFIED' }), customer(), 'NOT_CLASSIFIED'],
    ['not approved', product({}, ['NOT_APPROVED']), customer(), 'DATA_NOT_APPROVED'],
    ['approved before a safety change', product({}, ['APPROVAL_STALE']), customer(), 'DATA_NOT_APPROVED'],
    ['an allergy that is not in the library', product(), allergic([], true), 'ALLERGY_INFORMATION_INSUFFICIENT'],
    ['a declared allergen in the ingredients', product(), allergic(['water']), 'CONTAINS_DECLARED_ALLERGEN'],
    ['a declared allergen as a possible trace', product({ allergens: [{ ingredientId: 'nut', presence: 'MAY_CONTAIN' }] }), allergic(['nut']), 'CONTAINS_DECLARED_ALLERGEN'],
    ['an incomplete ingredient list', product({ ingredientsDeclaration: 'PARTIAL' }), allergic(['nut']), 'ALLERGENS_NOT_KNOWN'],
    ['no allergen statement', product({ allergenDeclaration: 'NOT_PROVIDED' }), allergic(['nut']), 'ALLERGENS_NOT_KNOWN'],
    ['another skin type', product({ skinTypeIds: ['dry'] }), customer(), 'SKIN_TYPE_NOT_SUITABLE'],
    ['a rule against the skin type', { ...product(), blockedSkinTypeIds: ['oily'] as string[] }, customer(), 'SKIN_TYPE_NOT_SUITABLE'],
    ['an unknown skin type and a product for one', product({ skinTypeIds: ['dry'] }), customer({ skinType: { status: 'UNKNOWN', value: null } }), 'SKIN_TYPE_NOT_SUITABLE'],
    ['sensitive skin', product({ sensitiveSkin: 'NOT_SUITABLE' }), customer({ sensitivity: { status: 'SELECTED', value: 'HIGH' } }), 'NOT_FOR_SENSITIVE_SKIN'],
    ['unknown sensitivity', product({ sensitiveSkin: 'UNKNOWN' }), customer({ sensitivity: { status: 'UNKNOWN', value: null } }), 'NOT_FOR_SENSITIVE_SKIN'],
    ['general care only', product({ generalCare: 'UNKNOWN' }), customer({ carePath: 'GENERAL_CARE' }), 'GENERAL_CARE_NOT_CONFIRMED'],
    ['an unknown customer', product({ generalCare: 'UNKNOWN' }), null, 'GENERAL_CARE_NOT_CONFIRMED'],
  ] as const)('refuses: %s', (_name, data, who, reason) => {
    expect(check(data, who)).toContain(reason);
  });
  it('does not apply face rules to make-up, but does apply allergies', () => {
    const makeup = product({ careClass: 'OTHER', skinTypeIds: [], sensitiveSkin: 'UNKNOWN', generalCare: 'UNKNOWN' }, ['NOT_FACE_SKINCARE', 'NOT_APPROVED']);
    expect(check(makeup, customer())).toEqual([]);
    expect(check(makeup, allergic(['water']))).toEqual(['CONTAINS_DECLARED_ALLERGEN']);
  });

  it('scores the match with the answers only, and says nothing about other products', () => {
    // Skin type 45 (0.6 of it: suits all types), concerns 35; no goals were chosen.
    expect(profileMatch(product(), customer(), 2)).toEqual({ value: 1, reasons: ['MATCHES_SKIN_TYPE', 'SUPPORTS_CONCERN'] });
    expect(profileMatch(product({ skinTypeIds: ['oily', 'dry', 'combination', 'normal'] }), customer(), 4).value).toBeCloseTo((45 * 0.6 + 35) / 80);
    expect(profileMatch(product({ careClass: 'OTHER' }), customer(), 2)).toEqual({ value: 0, reasons: [] });
  });
});

describe('popularity', () => {
  it('grows ever more slowly with orders and hardly moves for a single review', () => {
    // 70 x 1 + 30 x (3.5 / 5)
    expect(popularityScore(100, 100, 0, 0)).toBeCloseTo(0.91);
    expect(popularityScore(10, 100, 0, 0)).toBeGreaterThan(popularityScore(100, 100, 0, 0) / 2);
    expect(popularityScore(0, 100, 5, 1) - popularityScore(0, 100, 0, 0)).toBeLessThan(0.02);
    expect(popularityScore(100, 100, 5, 100_000)).toBeLessThanOrEqual(1);
    expect(popularityScore(0, 0, 0, 0)).toBeCloseTo(0.21);
  });
});

describe('context', () => {
  const contexts = new RecommendationContexts('x'.repeat(32));
  const products = ['0191d2a0-0000-7000-8000-000000000001', '0191d2a0-0000-7000-8000-000000000002'];

  it('comes back as it was issued, to the same customer, within a day', () => {
    const value = contexts.issue('FOR_YOU', 'u1', products, NOW);
    expect(contexts.read(value, 'u1', new Date(NOW.getTime() + 23 * 3_600_000))).toMatchObject({ section: 'FOR_YOU', productIds: products });
    expect(contexts.read(value, 'u1', new Date(NOW.getTime() + 25 * 3_600_000))).toBeNull();
    expect(contexts.read(value, 'u2', NOW)).toBeNull();
    expect(contexts.read(value, null, NOW)).toBeNull();
    expect(new RecommendationContexts('y'.repeat(32)).read(value, 'u1', NOW)).toBeNull();
  });

  it('refuses every changed byte and nonsense, and never names the customer', () => {
    const value = contexts.issue('POPULAR', null, products, NOW);
    const bytes = Buffer.from(value, 'base64url');
    for (let i = 0; i < bytes.length; i += 1) {
      const changed = Buffer.from(bytes);
      changed[i]! ^= 1;
      expect(contexts.read(changed.toString('base64url'), null, NOW)).toBeNull();
    }
    for (const nonsense of ['', 'abc', 'A'.repeat(500), value.slice(0, -4)]) expect(contexts.read(nonsense, null, NOW)).toBeNull();
    const secretId = '0191d2a0-0000-7000-8000-00000000abcd';
    expect(Buffer.from(contexts.issue('POPULAR', secretId, products, NOW), 'base64url').toString('hex')).not.toContain(secretId.replaceAll('-', ''));
  });
});

describe('settings', () => {
  const invalid = (change: (config: typeof DEFAULT_CONFIG) => void) => {
    const config = structuredClone(DEFAULT_CONFIG);
    change(config);
    return recommendationConfigSchema.safeParse(config).success;
  };
  it('accepts the defaults', () => expect(recommendationConfigSchema.parse(DEFAULT_CONFIG)).toEqual(DEFAULT_CONFIG));
  it.each([
    ['weights that are not 100', (c: typeof DEFAULT_CONFIG) => { c.weights.profile = 34; }],
    ['a priority above its limit', (c: typeof DEFAULT_CONFIG) => { c.weights.priority = 11; c.weights.profile = 34; }],
    ['a repeated view below one view', (c: typeof DEFAULT_CONFIG) => { c.eventPoints.repeatedView = 0; }],
    ['bought together after one order', (c: typeof DEFAULT_CONFIG) => { c.boughtTogether.minOrders = 1; }],
    ['bought together by one customer', (c: typeof DEFAULT_CONFIG) => { c.boughtTogether.minCustomers = 1; }],
    ['unlimited candidates', (c: typeof DEFAULT_CONFIG) => { c.limits.candidates = 5_000; }],
    ['an unknown section', (c: typeof DEFAULT_CONFIG) => { (c.sections as Record<string, boolean>).ADS = true; }],
  ])('refuses %s', (_name, change) => expect(invalid(change)).toBe(false));
});

describe('events', () => {
  const id = '0191d2a0-0000-7000-8000-000000000001';
  const parse = (...events: object[]) => recommendationEventsSchema.safeParse({ events }).success;
  it('accepts views, impressions and clicks, and nothing the server knows better or that is private', () => {
    expect(parse({ type: 'PRODUCT_VIEW', productId: id, source: 'SEARCH', occurredAt: '2027-01-01T10:00:00+03:00' })).toBe(true);
    for (const type of ['PURCHASE', 'CART_ADD', 'WISHLIST_ADD', 'RATING', 'NOT_INTERESTED']) expect(parse({ type, productId: id })).toBe(false);
    for (const extra of [{ searchTerm: 'acne' }, { userId: id }, { skinType: 'OILY' }, { weight: 100 }]) expect(parse({ type: 'PRODUCT_VIEW', productId: id, ...extra })).toBe(false);
    expect(parse()).toBe(false);
    expect(parse(...Array.from({ length: 51 }, () => ({ type: 'PRODUCT_VIEW', productId: id })))).toBe(false);
  });
});

describe('customer texts', () => {
  it('never calls a general list personal and always says that a combination was not checked', () => {
    expect(titleOf('FOR_YOU', 'PERSONAL').titleEn).toBe('Recommended for you');
    for (const basis of ['SALES', 'FEATURED', 'NEWEST'] as const) expect(titleOf('FOR_YOU', basis).titleEn).not.toMatch(/you/i);
    for (const section of ['COMPLEMENTARY', 'BOUGHT_TOGETHER'] as const) expect(noteOf(section, false)?.code).toBe('NOT_A_COMPATIBILITY_CHECK');
    for (const section of SECTIONS) expect(titleOf(section, 'PRODUCT').titleAr).toMatch(/[؀-ۿ]/);
  });
});

describe('bought together', () => {
  it('counts orders and customers per pair, in both directions, and drops what happened once', () => {
    const counter = new PairCounter();
    counter.add('u1', ['b', 'a']);
    counter.add('u1', ['a', 'b', 'c']);
    counter.add('u2', ['a']);
    counter.add('u3', ['d']);
    // A was in 3 of 4 orders, B in 2: together twice, by one customer.
    expect(counter.result().sort((x, y) => (x.productId < y.productId ? -1 : 1))).toEqual([
      { productId: 'a', relatedId: 'b', orders: 2, customers: 1, confidence: 2 / 3, lift: 8 / 6 },
      { productId: 'b', relatedId: 'a', orders: 2, customers: 1, confidence: 1, lift: 8 / 6 },
    ]);
  });
});

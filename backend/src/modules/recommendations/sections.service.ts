import { AppError } from '../../common/errors/AppError.js';
import type { ProductListItem } from '../catalog/catalog.types.js';
import type { FeatureFlags } from '../features/features.js';
import type { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import { resolvePair } from '../product-intelligence/product-intelligence.rules.js';
import { isAdult, type ActivityPermission } from '../skin-profile/activity-permission.js';
import type { SkinProfileContext, SkinProfileContextService } from '../skin-profile/skin-profile-context.service.js';
import type { CountEvent } from '../skin-intelligence/counters.js';
import type { RoutineService } from '../skin-routine/routine.service.js';
import type { BehaviourService } from './behaviour.js';
import type { CandidatesRepository, CandidateTraits } from './candidates.repository.js';
import { groupInterest, normalise, productInterest, type ProductActivity, type ProductInterest } from './interest.js';
import { personalExclusions, profileMatch, type PersonalExclusion } from './personal-eligibility.js';
import { byScore, diversify, effectiveWeights, totalScore, type SignalValues } from './ranking.js';
import type { RecommendationContexts } from './recommendation-context.js';
import { SECTIONS, type RecommendationConfig, type RecommendationSettingsService, type Section } from './recommendation-settings.js';
import { noteOf, reason, titleOf, type Basis, type ReasonCode } from './recommendation-texts.js';
import { isSubstitute, similarity } from './similarity.js';

/** Products the strongest interests are measured against. */
const MAX_ANCHORS = 10;
/** Below this two products have little more in common than a price. */
export const MIN_SIMILARITY = 0.3;
/** Fewer personal results than this are not worth a section; what is popular is shown instead, under its own name. */
export const MIN_PERSONAL_ITEMS = 3;
const MAX_VIEWED = 20;

/** Sections that are the customer's own list: repeating a product there is the point. */
const OWN_LISTS: ReadonlySet<Section> = new Set(['ROUTINE_PRODUCTS', 'RECENTLY_VIEWED', 'BUY_AGAIN']);
const PERSONAL_ONLY: ReadonlySet<Section> = new Set(['COMPLETE_ROUTINE', 'ROUTINE_PRODUCTS', 'RECENTLY_VIEWED', 'BUY_AGAIN']);
/** Made from the customer's own answers, activity or routine. Everything else is the same for everyone. */
const PERSONAL_BASES: ReadonlySet<Basis> = new Set(['PERSONAL', 'OWN_HISTORY', 'OWN_ROUTINE']);
const NEEDS_PRODUCT: ReadonlySet<Section> = new Set(['SIMILAR', 'COMPLEMENTARY', 'BOUGHT_TOGETHER', 'ALSO_LIKE']);

export const HOME_SECTIONS: readonly Section[] = ['FOR_YOU', 'COMPLETE_ROUTINE', 'RECENTLY_VIEWED', 'BUY_AGAIN', 'POPULAR'];
export const PRODUCT_SECTIONS: readonly Section[] = ['SIMILAR', 'COMPLEMENTARY', 'BOUGHT_TOGETHER', 'ALSO_LIKE'];

/** Whether personal suggestions are on for the viewer, and if not, what is missing. */
export type PersonalizationState = 'ON' | 'OFF' | 'SIGN_IN' | 'NOT_AVAILABLE';
export type Missing = 'SECTION_DISABLED' | 'FEATURE_NOT_AVAILABLE' | 'SIGN_IN_REQUIRED' | 'PERSONALIZATION_OFF' | 'NOT_ENOUGH_DATA';

export interface SectionItem {
  product: ProductListItem;
  reasons: Array<ReturnType<typeof reason>>;
  /** Only in routine sections. */
  isOwned?: boolean;
}
export interface SectionView {
  section: Section;
  contextId: string;
  titleEn: string;
  titleAr: string;
  personalized: boolean;
  basis: Basis;
  note: ReturnType<typeof noteOf>;
  items: SectionItem[];
}

interface Choice { id: string; reasons: ReasonCode[]; isOwned?: boolean }
interface Built { basis: Basis; picks: Choice[] }
type Result = Built | Missing;

/** A made-up customer for the dashboard's trial run. */
export interface SyntheticCustomer { profile: SkinProfileContext | null; allergens: readonly string[]; activity: ProductActivity[] }

export interface Explained {
  weights: RecommendationConfig['weights'];
  candidates: Array<{ id: string; score: number; signals: SignalValues; reasons: ReasonCode[] }>;
  excluded: Array<{ id: string; reasons: PersonalExclusion[] }>;
}

/** Everything one request needs about its viewer, read once and only when a section asks for it. */
interface Run {
  userId: string | null;
  config: RecommendationConfig;
  limit: number;
  /** The answers of an adult who allowed their use. Null for everyone else, who then gets what is the same for all. */
  profile: SkinProfileContext | null;
  /** Ingredients the customer declared an allergy to. Hidden from customers who agreed at any age, though only adults get personal choices. */
  allergens: readonly string[];
  /** The customer allowed the use of their activity. */
  behaviour: boolean;
  /** Null for guests and while personal suggestions are not released. */
  permission: ActivityPermission | null;
  state: PersonalizationState;
  activity(): Promise<{ all: ProductActivity[]; interests: ProductInterest[] }>;
  /** Not suggested to this customer in any section: rejected by them, or known to contain a declared allergen. */
  hidden(ids: readonly string[]): Promise<Set<string>>;
}

export class SectionsService {
  constructor(
    private readonly candidates: CandidatesRepository,
    private readonly behaviour: BehaviourService,
    private readonly settings: RecommendationSettingsService,
    private readonly profiles: SkinProfileContextService,
    private readonly intelligence: ProductIntelligenceService,
    private readonly catalog: { getProductsByIds(ids: string[]): Promise<ProductListItem[]> },
    private readonly routines: Pick<RoutineService, 'getCurrent' | 'getAlternatives'> | null,
    private readonly contexts: RecommendationContexts,
    private readonly features: FeatureFlags,
    private readonly now: () => Date = () => new Date(),
    private readonly count: CountEvent = () => undefined,
  ) {}

  /**
   * Several sections for one page. A product appears once, in the first section that has it, except in the customer's own
   * lists. Sections without a legitimate result are left out and named in `omitted`.
   */
  async getPage(userId: string | null, sections: readonly Section[], options: { productId?: string; limit?: number }) {
    const run = await this.start(userId, options.limit);
    const context = options.productId ? await this.contextOf(options.productId) : null;
    const results = new Map(await Promise.all(sections.map(async (section): Promise<[Section, Result]> => [section, await this.build(section, run, context)])));

    // On a page that already shows what is popular, the substitute for personal suggestions would only repeat it.
    const popular = results.get('POPULAR');
    const forYou = results.get('FOR_YOU');
    if (typeof popular === 'object' && typeof forYou === 'object' && forYou.basis !== 'PERSONAL') results.set('FOR_YOU', missingPersonal(run));

    const shown = new Set<string>();
    const kept: Array<{ section: Section; built: Built }> = [];
    const omitted: Array<{ section: Section; reason: Missing }> = [];
    for (const section of SECTIONS.filter((s) => results.has(s))) {
      const result = results.get(section)!;
      if (typeof result === 'string') {
        omitted.push({ section, reason: result });
        continue;
      }
      const picks = result.picks.filter((pick) => OWN_LISTS.has(section) || !shown.has(pick.id)).slice(0, run.limit);
      if (picks.length === 0) omitted.push({ section, reason: 'NOT_ENOUGH_DATA' });
      else kept.push({ section, built: { ...result, picks } });
      if (!OWN_LISTS.has(section)) picks.forEach((pick) => shown.add(pick.id));
    }
    const products = new Map((await this.catalog.getProductsByIds([...new Set(kept.flatMap(({ built }) => built.picks.map((p) => p.id)))])).map((p) => [p.id, p]));
    const views = kept.map(({ section, built }) => this.view(section, built, userId, products)).filter((view) => view.items.length > 0);
    for (const { section, basis } of views) this.count('SECTION_SHOWN', `${section}:${basis}`);
    for (const { section, reason: why } of omitted) this.count('SECTION_OMITTED', `${section}:${why}`);
    return { personalization: run.state, activity: run.permission, sections: views, omitted };
  }

  private view(section: Section, { basis, picks }: Built, userId: string | null, products: Map<string, ProductListItem>): SectionView {
    const items = picks.flatMap(({ id, reasons, isOwned }): SectionItem[] => {
      const product = products.get(id);
      return product ? [{ product, reasons: reasons.map(reason), ...(isOwned !== undefined && { isOwned }) }] : [];
    });
    const personalized = basis === 'PERSONAL';
    return {
      section,
      contextId: items.length === 0 ? '' : this.contexts.issue(section, userId, items.map((item) => item.product.id), this.now(), PERSONAL_BASES.has(basis)),
      ...titleOf(section, basis),
      personalized,
      basis,
      note: noteOf(section, personalized),
      items,
    };
  }

  // ---------------------------------------------------------------------------
  // The viewer
  // ---------------------------------------------------------------------------

  private async start(userId: string | null, limit?: number): Promise<Run> {
    const config = await this.settings.getConfig();
    const released = this.features.personalizedRecommendations;
    const [context, permission] = userId && released ? await Promise.all([this.profiles.getContext(userId), this.behaviour.permissionOf(userId)]) : [null, null];
    const behaviour = permission === 'ALLOWED';
    const agreed = context?.personalization.allowed ? context : null;
    const profile = agreed && isAdult(agreed.ageRange) ? agreed : null;
    // The permission of a customer under 18, or without a profile and so of unknown age, is on. `activity` says what is missing.
    const on = agreed !== null || behaviour || (userId !== null && context === null && permission === 'AGE_RESTRICTED' && (await this.behaviour.agreed(userId)));
    return this.runFor({
      userId, config, limit: Math.min(limit ?? config.limits.itemsPerSection, 20), profile, allergens: agreed?.allergies.ingredientIds ?? [], behaviour, permission,
      state: !released ? 'NOT_AVAILABLE' : !userId ? 'SIGN_IN' : on ? 'ON' : 'OFF',
      loadActivity: () => this.behaviour.getActivity(userId!, config),
    });
  }

  private runFor({ loadActivity, ...base }: Omit<Run, 'activity' | 'hidden'> & { loadActivity: () => Promise<ProductActivity[]> }): Run {
    let loaded: ReturnType<Run['activity']> | undefined;
    const now = this.now();
    const activity: Run['activity'] = () =>
      (loaded ??= (base.behaviour ? loadActivity() : Promise.resolve([])).then((all) => ({ all, interests: all.map((entry) => productInterest(entry, base.config, now)) })));
    return {
      ...base,
      activity,
      hidden: async (ids) => {
        const [{ interests }, containing] = await Promise.all([activity(), this.candidates.containing(ids, base.allergens)]);
        return new Set([...interests.filter((interest) => interest.rejected).map((interest) => interest.productId), ...containing]);
      },
    };
  }

  private async contextOf(productId: string): Promise<CandidateTraits> {
    const [product, visible] = await Promise.all([this.candidates.traits([productId]), this.catalog.getProductsByIds([productId])]);
    const traits = product.get(productId);
    if (!traits || visible.length === 0) throw AppError.notFound('Product not found');
    return traits;
  }

  // ---------------------------------------------------------------------------
  // Sections
  // ---------------------------------------------------------------------------

  private async build(section: Section, run: Run, context: CandidateTraits | null): Promise<Result> {
    if (!run.config.sections[section]) return 'SECTION_DISABLED';
    if (NEEDS_PRODUCT.has(section) && !context) return 'NOT_ENOUGH_DATA';
    if (PERSONAL_ONLY.has(section)) {
      if (run.state === 'NOT_AVAILABLE') return 'FEATURE_NOT_AVAILABLE';
      if (!run.userId) return 'SIGN_IN_REQUIRED';
    }
    const built = await this.pick(section, run, context);
    return typeof built === 'object' && built.picks.length === 0 ? 'NOT_ENOUGH_DATA' : built;
  }

  private pick(section: Section, run: Run, context: CandidateTraits | null): Promise<Result> {
    switch (section) {
      case 'FOR_YOU': return this.forYou(run);
      case 'POPULAR': return this.popular(run);
      case 'RECENTLY_VIEWED': return this.recentlyViewed(run);
      case 'BUY_AGAIN': return this.buyAgain(run);
      case 'ROUTINE_PRODUCTS': return this.routineProducts(run);
      case 'COMPLETE_ROUTINE': return this.completeRoutine(run);
      case 'SIMILAR': return this.similar(run, context!);
      case 'COMPLEMENTARY': return this.complementary(run, context!);
      case 'BOUGHT_TOGETHER': return this.boughtTogether(run, context!);
      case 'ALSO_LIKE': return this.alsoLike(run, context!);
    }
  }

  private async forYou(run: Run): Promise<Result> {
    const { ranked, excluded } = await this.rankPersonally(run);
    const reasons = new Map<string, number>();
    for (const refused of excluded) for (const why of refused.reasons) reasons.set(why, (reasons.get(why) ?? 0) + 1);
    for (const [why, products] of reasons) this.count('PERSONAL_EXCLUSION', why, products);
    if (ranked.length >= MIN_PERSONAL_ITEMS) return { basis: 'PERSONAL', picks: diversify(ranked, run.limit) };
    return this.substitute(run);
  }

  /** The same for everyone, and named for what it is. */
  private async substitute(run: Run): Promise<Built> {
    const popular = await this.popular(run);
    if (popular.picks.length >= MIN_PERSONAL_ITEMS) return popular;
    const featured = await this.spread(await this.candidates.featured(run.limit * 3), run, 'FEATURED');
    if (featured.length > 0) return { basis: 'FEATURED', picks: featured };
    return { basis: 'NEWEST', picks: await this.spread(await this.candidates.newest(run.limit * 3), run, 'NEW') };
  }

  private async popular(run: Run): Promise<Built> {
    return { basis: 'SALES', picks: await this.spread(await this.candidates.popular(run.limit * 4), run, 'POPULAR') };
  }

  /** Keeps the order, leaves out what is hidden for this customer and spreads brands and categories. */
  private async spread(ids: string[], run: Run, code: ReasonCode): Promise<Choice[]> {
    const [traits, hidden] = await Promise.all([this.candidates.traits(ids), run.hidden(ids)]);
    return diversify(ids.flatMap((id) => (traits.has(id) && !hidden.has(id) ? [traits.get(id)!] : [])), run.limit).map(({ id }) => ({ id, reasons: [code] }));
  }

  private async recentlyViewed(run: Run): Promise<Result> {
    if (!run.behaviour) return 'PERSONALIZATION_OFF';
    const { all } = await run.activity();
    const viewed = all.flatMap(({ productId, views }) => (views ? [{ id: productId, at: views.lastAt.getTime() }] : []));
    viewed.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
    return { basis: 'OWN_HISTORY', picks: viewed.slice(0, MAX_VIEWED).map(({ id }) => ({ id, reasons: ['VIEWED'] })) };
  }

  /**
   * Bought and kept, most recent first. It says nothing about the product being used up, and is not ordered by how long
   * ago it was bought in any other sense.
   */
  private async buyAgain(run: Run): Promise<Result> {
    if (!run.behaviour) return 'PERSONALIZATION_OFF';
    const { all, interests } = await run.activity();
    const rejected = new Set(interests.filter((i) => i.rejected).map((i) => i.productId));
    const bought = all.flatMap(({ productId, purchasedAt, inCartAt }) => (purchasedAt && !inCartAt && !rejected.has(productId) ? [{ id: productId, at: purchasedAt.getTime() }] : []));
    const available = await this.candidates.available(bought.map((b) => b.id));
    bought.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
    return { basis: 'OWN_HISTORY', picks: bought.filter((b) => available.has(b.id)).map(({ id }) => ({ id, reasons: ['BOUGHT_BEFORE'] })) };
  }

  /** The routine as the routine module sees it today, or null when it must not be followed or is not up to date. */
  private async validRoutine(run: Run) {
    if (!this.features.skinRoutine || !this.routines) return 'FEATURE_NOT_AVAILABLE' as const;
    if (!run.profile) return 'PERSONALIZATION_OFF' as const;
    const { routine } = await this.routines.getCurrent(run.userId!);
    return routine && routine.isActive && routine.state.status === 'CURRENT' ? routine : ('NOT_ENOUGH_DATA' as const);
  }

  private async routineProducts(run: Run): Promise<Result> {
    const routine = await this.validRoutine(run);
    if (typeof routine === 'string') return routine;
    const picks = new Map<string, Choice>();
    for (const step of routine.periods.flatMap((period) => period.steps)) if (step.product) picks.set(step.product.id, { id: step.product.id, reasons: ['IN_YOUR_ROUTINE'], isOwned: step.isOwned });
    return { basis: 'OWN_ROUTINE', picks: [...picks.values()] };
  }

  /**
   * What the customer still needs for the routine they already chose: its products they do not have, and one product for each
   * empty required step. The routine module decides what fits; optional steps are never proposed.
   */
  private async completeRoutine(run: Run): Promise<Result> {
    const routine = await this.validRoutine(run);
    if (typeof routine === 'string') return routine;
    const steps = routine.periods.flatMap((period) => period.steps);
    const { all } = await run.activity();
    const inCart = new Set(all.filter((a) => a.inCartAt).map((a) => a.productId));
    const picks = new Map<string, Choice>();
    for (const step of steps) if (step.product && !step.isOwned) picks.set(step.product.id, { id: step.product.id, reasons: ['IN_YOUR_ROUTINE'], isOwned: false });
    const empty = steps.filter((step) => step.isRequired && !step.product);
    const options = await Promise.all(empty.map((step) => this.routines!.getAlternatives(run.userId!, routine.id, step.id)));
    for (const { items } of options) {
      const first = items.find((item) => !item.isOwned);
      if (first && !picks.has(first.product.id)) picks.set(first.product.id, { id: first.product.id, reasons: ['FILLS_ROUTINE_STEP'], isOwned: false });
    }
    const available = await this.candidates.available([...picks.keys()]);
    return { basis: 'OWN_ROUTINE', picks: [...picks.values()].filter(({ id }) => available.has(id) && !inCart.has(id)) };
  }

  /** Substitutes: what an administrator linked first, then the most alike. */
  private async similar(run: Run, product: CandidateTraits): Promise<Built> {
    const perPool = Math.ceil(run.config.limits.candidates / 3);
    const [links, sameStep, sameCategory] = await Promise.all([
      this.candidates.linked([product.id], 'SIMILAR', 50),
      this.candidates.ofStep(product.stepId, perPool),
      this.candidates.inCategories(product.categoryIds, perPool * 2),
    ]);
    const linked = [...new Set(links.map((link) => link.id))];
    const ids = [...new Set([...linked, ...sameStep, ...sameCategory])].filter((id) => id !== product.id);
    const [traits, available, hidden] = await Promise.all([this.candidates.traits(ids), this.candidates.available(linked), run.hidden(ids)]);
    const isLinked = new Set(linked);
    const manual = linked.filter((id) => available.has(id) && !hidden.has(id)).map((id): Choice => ({ id, reasons: ['STORE_LINK', ...likeness(product, traits.get(id)!)] }));
    const automatic = [...traits.values()]
      .filter((other) => !isLinked.has(other.id) && !hidden.has(other.id) && isSubstitute(product, other))
      .map((other) => ({ ...other, score: similarity(product, other), reasons: likeness(product, other) }))
      .filter((other) => other.score >= MIN_SIMILARITY)
      .sort((a, b) => b.score - a.score || b.popularity - a.popularity || (a.id < b.id ? -1 : 1));
    return { basis: 'PRODUCT', picks: [...manual, ...automatic.map(({ id, reasons }): Choice => ({ id, reasons }))].slice(0, run.limit) };
  }

  /** Only what an administrator linked. Not a statement that the products may be used together. */
  private async complementary(run: Run, product: CandidateTraits): Promise<Built> {
    const ids = [...new Set((await this.candidates.linked([product.id], 'COMPLEMENTARY', 50)).map((link) => link.id))];
    return { basis: 'PRODUCT', picks: (await this.combinable(run, product, ids)).map((id) => ({ id, reasons: ['STORE_LINK'] })) };
  }

  /** Completed orders only, with enough of them. Without enough evidence there is no section and no substitute. */
  private async boughtTogether(run: Run, product: CandidateTraits): Promise<Built> {
    const ids = await this.candidates.boughtTogether([product.id], run.config.boughtTogether, 50);
    return { basis: 'SALES', picks: (await this.combinable(run, product, ids)).map((id) => ({ id, reasons: ['BOUGHT_TOGETHER'] })) };
  }

  /** Available, not hidden, and without an approved rule that says the two must not be used together. */
  private async combinable(run: Run, product: CandidateTraits, ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const [available, hidden, { products, rules }] = await Promise.all([this.candidates.available(ids), run.hidden(ids), this.intelligence.loadRoutineIntelligence([product.id, ...ids])]);
    const own = products.get(product.id)?.composition;
    return ids
      .filter((id) => {
        const other = products.get(id)?.composition;
        if (id === product.id || !available.has(id) || hidden.has(id)) return false;
        const pair = own && other ? resolvePair(own, other, rules) : null;
        return !pair || (pair.sameRoutine !== 'BLOCK' && pair.samePeriod !== 'BLOCK');
      })
      .slice(0, run.limit);
  }

  /**
   * Things around this product that do not replace it: other products of the brand, neighbouring categories, the same
   * concerns. With permission the customer's own interests decide the order, under the personal rules.
   */
  private async alsoLike(run: Run, product: CandidateTraits): Promise<Built> {
    const perPool = Math.ceil(run.config.limits.candidates / 3);
    const neighbours = await this.candidates.neighbours(product.categoryIds);
    const pools = await Promise.all([
      this.candidates.ofBrands(product.brandId ? [product.brandId] : [], perPool),
      this.candidates.inCategories(neighbours, perPool),
      this.candidates.popular(perPool),
    ]);
    const ids = [...new Set(pools.flat())].filter((id) => id !== product.id);
    const personal = await this.rankPersonally(run, { ids, product });
    if (personal.ranked.length >= MIN_PERSONAL_ITEMS) return { basis: 'PERSONAL', picks: diversify(personal.ranked, run.limit) };

    const [traits, hidden] = await Promise.all([this.candidates.traits(ids), run.hidden(ids)]);
    const near = new Set(neighbours);
    const ranked = [...traits.values()]
      .filter((other) => !hidden.has(other.id) && !isSubstitute(product, other) && isRelated(product, other, near))
      .map((other) => ({ ...other, score: similarity(product, other) * 80 + other.popularity * 20, reasons: likeness(product, other) }))
      .sort(byScore);
    return { basis: 'PRODUCT', picks: diversify(ranked, run.limit) };
  }

  // ---------------------------------------------------------------------------
  // Personal ranking
  // ---------------------------------------------------------------------------

  /** `around` limits the choice to products near the one that is being viewed. */
  private async rankPersonally(run: Run, around?: { ids: string[]; product: CandidateTraits }) {
    const { config, profile } = run;
    const { all, interests } = await run.activity();
    const answers = profile && !profile.allergies.blocksAutomaticSelection ? profile : null;
    const hasAnswers = answers !== null && (answers.skinType.value !== null || answers.concerns.values.length + answers.goals.values.length > 0);
    const anchors = [...interests].filter((i) => i.value > 0).sort((a, b) => b.value - a.value || (a.productId < b.productId ? -1 : 1)).slice(0, MAX_ANCHORS);
    const weights = effectiveWeights(config.weights, { profile: hasAnswers, similarity: anchors.length > 0, behaviour: anchors.length > 0, popularity: true });
    const nothing = { ranked: [], excluded: [], weights };
    if (!hasAnswers && anchors.length === 0) return nothing;

    const known = await this.candidates.traits([...new Set([...anchors, ...interests.slice(0, 200)].map((i) => i.productId))]);
    const categories = groupInterest(interests, (id) => known.get(id)?.categoryIds ?? []);
    const brands = groupInterest(interests, (id) => (known.get(id)?.brandId ? [known.get(id)!.brandId!] : []));
    const anchorIds = anchors.map((a) => a.productId);
    const links = await this.candidates.linked(anchorIds, 'SIMILAR', 100);

    const pool = around ? around.ids : await this.personalPool({ run, answers: hasAnswers ? answers : null, categories, brands, links: links.map((l) => l.id), anchorIds });
    const skip = new Set([
      ...interests.filter((i) => i.rejected || i.purchased).map((i) => i.productId),
      ...all.filter((a) => a.inCartAt).map((a) => a.productId),
      ...(profile?.ownedProducts ?? []).map((o) => o.productId),
    ]);
    const ids = [...new Set(pool)].filter((id) => !skip.has(id)).slice(0, config.limits.candidates);
    const [traits, { products }, skinTypes] = await Promise.all([this.candidates.traits(ids), this.intelligence.loadRoutineIntelligence(ids), this.candidates.activeSkinTypeIds()]);

    const manual = new Map<string, Set<string>>();
    for (const { of, id } of links) manual.set(of, (manual.get(of) ?? new Set()).add(id));
    const ranked: Array<CandidateTraits & { score: number; signals: SignalValues; reasons: ReasonCode[] }> = [];
    const excluded: Explained['excluded'] = [];
    for (const id of ids) {
      const candidate = traits.get(id);
      const data = products.get(id);
      if (!candidate || !data || (around && isSubstitute(around.product, candidate))) continue;
      const refused = personalExclusions(data, profile, skinTypes);
      if (refused.length > 0) {
        excluded.push({ id, reasons: refused });
        continue;
      }
      const match = hasAnswers ? profileMatch(data, answers, skinTypes.length) : { value: 0, reasons: [] };
      const closest = Math.max(
        0,
        ...anchors.map((anchor) => {
          const other = known.get(anchor.productId);
          const alike = manual.get(anchor.productId)?.has(id) ? 1 : other ? similarity(other, candidate) : 0;
          return alike < MIN_SIMILARITY ? 0 : alike * normalise(anchor.value);
        }),
      );
      const category = Math.max(0, ...candidate.categoryIds.map((c) => categories.get(c) ?? 0));
      const brand = candidate.brandId ? (brands.get(candidate.brandId) ?? 0) : 0;
      const signals: SignalValues = { profile: match.value, similarity: closest, behaviour: 0.6 * category + 0.4 * brand, popularity: candidate.popularity, priority: candidate.priority };
      const reasons: ReasonCode[] = [
        ...match.reasons,
        ...(closest > 0 ? (['SIMILAR_TO_INTEREST'] as const) : []),
        ...(category > 0 ? (['CATEGORY_INTEREST'] as const) : []),
        ...(brand > 0 ? (['BRAND_INTEREST'] as const) : []),
      ];
      // Popular or promoted alone is not a reason to call something personal.
      if (signals.profile + signals.similarity + signals.behaviour <= 0) continue;
      ranked.push({ ...candidate, score: totalScore(weights, signals), signals, reasons });
    }
    return { ranked: ranked.sort(byScore), excluded, weights };
  }

  private async personalPool({ run, answers, categories, brands, links, anchorIds }: {
    run: Run; answers: SkinProfileContext | null; categories: Map<string, number>; brands: Map<string, number>; links: string[]; anchorIds: string[];
  }): Promise<string[]> {
    const { config } = run;
    const share = (part: number) => Math.ceil(config.limits.candidates * part);
    const top = (groups: Map<string, number>, count: number) =>
      [...groups].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, count).map(([id]) => id);
    const [matching, inCategories, ofBrands, together, popular, prioritised] = await Promise.all([
      answers
        ? this.candidates.matching({
            skinTypeId: answers.skinType.value?.id ?? null, concernIds: answers.concerns.values.map((c) => c.id), goalIds: answers.goals.values.map((g) => g.id),
            generalCareOnly: answers.carePath === 'GENERAL_CARE',
          }, share(0.5))
        : [],
      this.candidates.inCategories(top(categories, 5), share(0.35)),
      this.candidates.ofBrands(top(brands, 3), share(0.15)),
      this.candidates.boughtTogether(anchorIds, config.boughtTogether, share(0.1)),
      this.candidates.popular(share(0.2)),
      config.weights.priority > 0 ? this.candidates.prioritised(share(0.05)) : [],
    ]);
    const linked = await this.candidates.available([...links, ...together]);
    return [...linked].concat(matching, inCategories, ofBrands, prioritised, popular);
  }

  /** The dashboard's trial run: the real ranking for a made-up customer, with the reasons behind it. */
  async explain(customer: SyntheticCustomer, config: RecommendationConfig): Promise<Explained & { result: Built | null }> {
    const run = this.runFor({
      userId: null, config, limit: config.limits.itemsPerSection, profile: customer.profile, allergens: customer.allergens, behaviour: customer.activity.length > 0, permission: null, state: 'ON', loadActivity: () => Promise.resolve(customer.activity),
    });
    const { ranked, excluded, weights } = await this.rankPersonally(run);
    const result = ranked.length >= MIN_PERSONAL_ITEMS ? { basis: 'PERSONAL' as const, picks: diversify(ranked, run.limit) } : await this.substitute(run);
    return { weights, excluded, candidates: ranked.map(({ id, score, signals, reasons }) => ({ id, score, signals, reasons })), result: result.picks.length > 0 ? result : null };
  }
}

const missingPersonal = (run: Run): Missing =>
  run.state === 'NOT_AVAILABLE' ? 'FEATURE_NOT_AVAILABLE' : run.state === 'SIGN_IN' ? 'SIGN_IN_REQUIRED' : run.state === 'OFF' ? 'PERSONALIZATION_OFF' : 'NOT_ENOUGH_DATA';

const shares = (a: readonly string[], b: readonly string[]) => a.some((id) => b.includes(id));

const isRelated = (product: CandidateTraits, other: CandidateTraits, neighbours: ReadonlySet<string>) =>
  (product.brandId !== null && product.brandId === other.brandId) || other.categoryIds.some((id) => neighbours.has(id)) || shares(product.concernIds, other.concernIds);

/** Facts of the catalogue only. That two products are tagged with one concern is not said: the tags may be unapproved. */
function likeness(product: CandidateTraits, other: CandidateTraits): ReasonCode[] {
  return [
    ...(product.stepId !== null && product.stepId === other.stepId ? (['SAME_STEP'] as const) : []),
    ...(shares(product.categoryIds, other.categoryIds) ? (['SAME_CATEGORY'] as const) : []),
    ...(product.brandId !== null && product.brandId === other.brandId ? (['SAME_BRAND'] as const) : []),
    ...(product.priceCents > 0 && other.priceCents > 0 && Math.min(product.priceCents, other.priceCents) / Math.max(product.priceCents, other.priceCents) >= 0.8 ? (['SIMILAR_PRICE'] as const) : []),
  ];
}

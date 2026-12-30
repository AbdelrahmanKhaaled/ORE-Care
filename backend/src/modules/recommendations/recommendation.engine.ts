import type {
  RankedRecommendation,
  RecommendationCandidate,
  RecommendationEngineInput,
  RecommendationProvider,
  SkinLabel,
} from './recommendations.types.js';

export const SCORING_RULES = {
  skinType: 30,
  concern: 20,
  goal: 15,
  /** Only the strongest N matches per category count towards the score. */
  maxScoredConcerns: 3,
  maxScoredGoals: 2,
} as const;

interface Rule {
  points: number;
  reason: string;
}

interface ScoringContext {
  skinType: SkinLabel | null;
  concerns: Map<string, SkinLabel>;
  goals: SkinLabel[];
  maxScore: number;
}

/**
 * Rule-based scoring. Each product earns points for matching the skin type, concerns and beauty goals the
 * customer declared; the total is normalised to 0–100 against the best score achievable for this customer.
 * Products with no match are dropped.
 *
 * Skin analysis results are deliberately not an input: they are placeholder values, not measurements, so they
 * must never influence ranking (Phase 00 decision D2).
 */
export function generateRecommendations(input: RecommendationEngineInput): RankedRecommendation[] {
  const context = buildContext(input);

  const scored = input.products
    .map((product) => ({ product, ...scoreProduct(product, context) }))
    .filter((entry) => entry.rawScore > 0);

  scored.sort(
    (a, b) =>
      b.rawScore - a.rawScore ||
      Number(b.product.isFeatured) - Number(a.product.isFeatured) ||
      b.product.ratingAvg - a.product.ratingAvg ||
      b.product.purchaseCount - a.product.purchaseCount ||
      a.product.name.localeCompare(b.product.name) ||
      a.product.productId.localeCompare(b.product.productId),
  );

  return scored.map(({ product, rawScore, reasons }) => ({
    productId: product.productId,
    score: Math.max(1, Math.min(100, Math.round((rawScore / context.maxScore) * 100))),
    reasons,
  }));
}

export const ruleBasedRecommendationProvider: RecommendationProvider = {
  generate: generateRecommendations,
};

function buildContext({ profile }: RecommendationEngineInput): ScoringContext {
  const concerns = new Map(profile.concerns.map((concern) => [concern.id, concern]));
  const maxScore =
    (profile.skinType ? SCORING_RULES.skinType : 0) +
    Math.min(concerns.size, SCORING_RULES.maxScoredConcerns) * SCORING_RULES.concern +
    Math.min(profile.goals.length, SCORING_RULES.maxScoredGoals) * SCORING_RULES.goal;

  return { skinType: profile.skinType, concerns, goals: profile.goals, maxScore };
}

function scoreProduct(
  product: RecommendationCandidate,
  context: ScoringContext,
): { rawScore: number; reasons: string[] } {
  const { skinType } = context;
  const skinTypeRules: Rule[] =
    skinType && product.skinTypeIds.includes(skinType.id)
      ? [{ points: SCORING_RULES.skinType, reason: `Matches ${lower(skinType.name)} skin` }]
      : [];

  const concernRules: Rule[] = [];
  for (const concernId of new Set(product.concernIds)) {
    const concern = context.concerns.get(concernId);
    if (concern) concernRules.push({ points: SCORING_RULES.concern, reason: `Targets ${lower(concern.name)} concern` });
  }

  const productGoalIds = new Set(product.goals.map((g) => g.id));
  const goalRules: Rule[] = context.goals
    .filter((goal) => productGoalIds.has(goal.id))
    .map((goal) => ({ points: SCORING_RULES.goal, reason: `Supports your ${lower(goal.name)} goal` }));

  const rawScore =
    sumPoints(skinTypeRules) +
    sumPoints(concernRules.slice(0, SCORING_RULES.maxScoredConcerns)) +
    sumPoints(goalRules.slice(0, SCORING_RULES.maxScoredGoals));

  return { rawScore, reasons: [...skinTypeRules, ...concernRules, ...goalRules].map((r) => r.reason) };
}

function sumPoints(rules: Rule[]): number {
  return rules.reduce((sum, rule) => sum + rule.points, 0);
}

function lower(value: string): string {
  return value.toLowerCase().replace(/_/g, ' ');
}

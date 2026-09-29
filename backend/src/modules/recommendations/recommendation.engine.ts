import type { AiMetricType } from '../../generated/prisma/enums.js';
import type {
  RankedRecommendation,
  RecommendationCandidate,
  RecommendationEngineInput,
  RecommendationProvider,
  SkinLabel,
} from './recommendations.types.js';

export const SCORING_RULES = {
  primarySkinType: 30,
  secondarySkinType: 15,
  concern: 20,
  confirmedConcern: 25,
  goal: 15,
  weakMetric: 10,
  /** Only the strongest N matches per category count towards the score. */
  maxScoredConcerns: 3,
  maxScoredGoals: 2,
  maxScoredMetrics: 2,
  /** Analysis metric scores below this value are treated as areas to improve. */
  weakMetricThreshold: 60,
} as const;

/** Beauty goal (by code) that addresses a weak analysis metric. */
export const METRIC_GOAL_CODES: Record<AiMetricType, string> = {
  HYDRATION: 'HYDRATION',
  BRIGHTNESS: 'BRIGHTENING',
  PORES: 'OIL_CONTROL',
  SENSITIVITY: 'SOOTHING',
  TEXTURE: 'SKIN_REPAIR',
};

type ConcernSource = 'profile' | 'analysis' | 'both';

interface Rule {
  points: number;
  reason: string;
}

interface ScoringContext {
  primarySkinType: { label: SkinLabel; fromAnalysis: boolean };
  secondarySkinType: SkinLabel | null;
  concerns: Map<string, { label: SkinLabel; source: ConcernSource }>;
  goals: SkinLabel[];
  weakMetrics: Array<{ metric: AiMetricType; goalCode: string }>;
  maxScore: number;
}

/**
 * Rule-based scoring. Each product earns points for matching the user's skin type,
 * concerns, beauty goals and weak analysis metrics; the total is normalised to 0–100
 * against the best score achievable for this user. Products with no match are dropped.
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

function buildContext({ profile, analysis }: RecommendationEngineInput): ScoringContext {
  const analysisSkinType = analysis?.skinType ?? null;
  const primarySkinType = analysisSkinType
    ? { label: analysisSkinType, fromAnalysis: true }
    : { label: profile.skinType, fromAnalysis: false };
  const secondarySkinType =
    analysisSkinType && analysisSkinType.id !== profile.skinType.id ? profile.skinType : null;

  const concerns = new Map<string, { label: SkinLabel; source: ConcernSource }>();
  for (const concern of profile.concerns) {
    concerns.set(concern.id, { label: concern, source: 'profile' });
  }
  for (const concern of analysis?.concerns ?? []) {
    const existing = concerns.get(concern.id);
    concerns.set(concern.id, { label: concern, source: existing ? 'both' : 'analysis' });
  }

  const weakMetrics = (analysis?.metrics ?? [])
    .filter((m) => m.score < SCORING_RULES.weakMetricThreshold)
    .sort((a, b) => a.score - b.score)
    .map((m) => ({ metric: m.metric, goalCode: METRIC_GOAL_CODES[m.metric] }));

  const concernPoints = [...concerns.values()].map((c) => concernRulePoints(c.source));
  const maxScore =
    SCORING_RULES.primarySkinType +
    (secondarySkinType ? SCORING_RULES.secondarySkinType : 0) +
    sumTop(concernPoints, SCORING_RULES.maxScoredConcerns) +
    Math.min(profile.goals.length, SCORING_RULES.maxScoredGoals) * SCORING_RULES.goal +
    Math.min(weakMetrics.length, SCORING_RULES.maxScoredMetrics) * SCORING_RULES.weakMetric;

  return { primarySkinType, secondarySkinType, concerns, goals: profile.goals, weakMetrics, maxScore };
}

function scoreProduct(
  product: RecommendationCandidate,
  context: ScoringContext,
): { rawScore: number; reasons: string[] } {
  const skinTypeRules: Rule[] = [];
  const concernRules: Rule[] = [];
  const goalRules: Rule[] = [];
  const metricRules: Rule[] = [];

  const { label: primary, fromAnalysis } = context.primarySkinType;
  if (product.skinTypeIds.includes(primary.id)) {
    skinTypeRules.push({
      points: SCORING_RULES.primarySkinType,
      reason: fromAnalysis
        ? `Matches your ${lower(primary.name)} skin detected by skin analysis`
        : `Matches ${lower(primary.name)} skin`,
    });
  }
  if (context.secondarySkinType && product.skinTypeIds.includes(context.secondarySkinType.id)) {
    skinTypeRules.push({
      points: SCORING_RULES.secondarySkinType,
      reason: `Also suits the ${lower(context.secondarySkinType.name)} skin in your profile`,
    });
  }

  for (const concernId of product.concernIds) {
    const concern = context.concerns.get(concernId);
    if (!concern) continue;
    const name = lower(concern.label.name);
    concernRules.push({
      points: concernRulePoints(concern.source),
      reason:
        concern.source === 'both'
          ? `Targets ${name} concern (confirmed by skin analysis)`
          : concern.source === 'analysis'
            ? `Targets ${name} detected by skin analysis`
            : `Targets ${name} concern`,
    });
  }

  const productGoalIds = new Set(product.goals.map((g) => g.id));
  for (const goal of context.goals) {
    if (productGoalIds.has(goal.id)) {
      goalRules.push({ points: SCORING_RULES.goal, reason: `Supports your ${lower(goal.name)} goal` });
    }
  }

  const productGoalCodes = new Set(product.goals.map((g) => g.code));
  for (const weak of context.weakMetrics) {
    if (productGoalCodes.has(weak.goalCode)) {
      metricRules.push({
        points: SCORING_RULES.weakMetric,
        reason: `Helps improve ${lower(weak.metric)} based on your skin analysis`,
      });
    }
  }

  const byPoints = (a: Rule, b: Rule) => b.points - a.points;
  concernRules.sort(byPoints);

  const rawScore =
    sumTop(skinTypeRules.map((r) => r.points), 2) +
    sumTop(concernRules.map((r) => r.points), SCORING_RULES.maxScoredConcerns) +
    sumTop(goalRules.map((r) => r.points), SCORING_RULES.maxScoredGoals) +
    sumTop(metricRules.map((r) => r.points), SCORING_RULES.maxScoredMetrics);

  const reasons = [...skinTypeRules, ...concernRules, ...goalRules, ...metricRules].map((r) => r.reason);

  return { rawScore, reasons };
}

function concernRulePoints(source: ConcernSource): number {
  return source === 'both' ? SCORING_RULES.confirmedConcern : SCORING_RULES.concern;
}

function sumTop(values: number[], count: number): number {
  return [...values]
    .sort((a, b) => b - a)
    .slice(0, count)
    .reduce((sum, value) => sum + value, 0);
}

function lower(value: string): string {
  return value.toLowerCase().replace(/_/g, ' ');
}

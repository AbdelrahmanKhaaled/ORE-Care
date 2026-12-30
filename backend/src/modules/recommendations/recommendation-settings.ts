import { z } from 'zod';

import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { SettingsRepository } from '../settings/settings.repository.js';
import { VersionedSetting } from '../settings/versioned-setting.js';

export const RECOMMENDATION_SETTINGS_KEY = 'recommendation_settings';

/** Every section the API knows. The order is the order on a page, and decides which section keeps a repeated product. */
export const SECTIONS = [
  'FOR_YOU', 'COMPLETE_ROUTINE', 'ROUTINE_PRODUCTS', 'RECENTLY_VIEWED', 'BUY_AGAIN', 'POPULAR',
  'SIMILAR', 'COMPLEMENTARY', 'BOUGHT_TOGETHER', 'ALSO_LIKE',
] as const;
export type Section = (typeof SECTIONS)[number];

/** However the weights are set, an administrator's priority never decides more than this share of a ranking. */
export const MAX_ADMIN_WEIGHT = 10;
/** Totals are recalculated for this many days, so the events they need must be kept at least as long. */
export const METRICS_WINDOW_DAYS = 30;

const whole = (min: number, max: number) => z.number().int('Must be a whole number').min(min, `At least ${min}`).max(max, `At most ${max}`);
const points = z.number().min(0, 'At least 0').max(20, 'At most 20');

export const recommendationConfigSchema = z.strictObject({
  sections: z.strictObject(Object.fromEntries(SECTIONS.map((section) => [section, z.boolean()])) as Record<Section, z.ZodBoolean>),
  /** Shares of the "for you" ranking; together 100. */
  weights: z
    .strictObject({ profile: whole(0, 100), similarity: whole(0, 100), behaviour: whole(0, 100), popularity: whole(1, 100), priority: whole(0, MAX_ADMIN_WEIGHT) })
    .refine((w) => w.profile + w.similarity + w.behaviour + w.popularity + w.priority === 100, 'The weights must add up to 100'),
  eventPoints: z
    .strictObject({ view: points, repeatedView: points, search: points, wishlist: points, cart: points, positiveRating: points, purchase: points })
    .refine((p) => p.repeatedView >= p.view, { path: ['repeatedView'], message: 'Cannot be lower than a single view' }),
  halfLifeDays: z.strictObject({ browsing: whole(1, 90), intent: whole(1, 180), purchase: whole(7, 730) }),
  notInterestedDays: whole(1, 365),
  popularityWindowDays: whole(7, 365),
  boughtTogether: z.strictObject({ minOrders: whole(2, 1000), minCustomers: whole(2, 1000), minLift: z.number().min(1, 'At least 1').max(100, 'At most 100') }),
  limits: z.strictObject({ candidates: whole(50, 500), itemsPerSection: whole(4, 20) }),
  retention: z.strictObject({
    /** Older events are not used. */
    days: whole(METRICS_WINDOW_DAYS, 730),
    /** Also delete them. Off until the retention period is legally approved. */
    deleteExpired: z.boolean(),
  }),
});
export type RecommendationConfig = z.infer<typeof recommendationConfigSchema>;

/** Proposals for evaluation, not approved business rules. */
export const DEFAULT_CONFIG: RecommendationConfig = {
  sections: Object.fromEntries(SECTIONS.map((section) => [section, true])) as Record<Section, boolean>,
  weights: { profile: 35, similarity: 25, behaviour: 20, popularity: 10, priority: 10 },
  eventPoints: { view: 1, repeatedView: 3, search: 2, wishlist: 6, cart: 7, positiveRating: 5, purchase: 10 },
  halfLifeDays: { browsing: 14, intent: 30, purchase: 120 },
  notInterestedDays: 180,
  popularityWindowDays: 90,
  boughtTogether: { minOrders: 5, minCustomers: 3, minLift: 1.2 },
  limits: { candidates: 300, itemsPerSection: 8 },
  retention: { days: 180, deleteExpired: false },
};

export const saveRecommendationSettingsSchema = z.strictObject({ expectedVersion: z.number().int().min(0), config: recommendationConfigSchema });
export type SaveRecommendationSettingsInput = z.infer<typeof saveRecommendationSettingsSchema>;

export class RecommendationSettingsService extends VersionedSetting<RecommendationConfig> {
  constructor(repository: SettingsRepository, audit?: AuditService) {
    super({ key: RECOMMENDATION_SETTINGS_KEY, schema: recommendationConfigSchema, defaults: DEFAULT_CONFIG, auditAction: 'RECOMMENDATION_SETTINGS_UPDATED' }, repository, audit);
  }

  override async getState() {
    return withLimits(await super.getState());
  }

  override async save(input: SaveRecommendationSettingsInput, audit: AuditActorContext) {
    return withLimits(await super.save(input, audit));
  }
}

const withLimits = <T extends object>(state: T) => ({ ...state, limits: { maxPriorityWeight: MAX_ADMIN_WEIGHT } });

import type { RecommendationConfig } from './recommendation-settings.js';

/**
 * What a customer's own actions say about their interests. Pure functions: the same activity at the same moment always
 * gives the same numbers.
 *
 * One product counts once, by its strongest signal. Viewing, saving and buying the same product is one interest that grew,
 * not three. Only a good rating adds to it, because it says something new.
 */
export interface ProductActivity {
  productId: string;
  /** Separate visits: at most one per product and half hour. */
  views?: { count: number; lastAt: Date };
  /** Last time the product was opened from search results. */
  searchedAt?: Date;
  /** On the wishlist now, or in the cart now. Removing the product ends the signal. */
  wishlistedAt?: Date;
  inCartAt?: Date;
  /** Last completed purchase of which something was kept. Cancelled, refunded and returned units never arrive here. */
  purchasedAt?: Date;
  rating?: { stars: number; at: Date };
  notInterestedAt?: Date;
}

export interface ProductInterest {
  productId: string;
  /** 0 to MAX_INTEREST. */
  value: number;
  /** Bounded dislike that lowers the same category and brand a little. 0 or negative. */
  dislike: number;
  /** Never suggested while true. Nothing else is excluded because of it. */
  rejected: boolean;
  purchased: boolean;
}

export const MAX_INTEREST = 15;
/** Two separate visits make a repeated view. */
export const REPEATED_VIEWS = 2;
const POSITIVE_STARS = 4;
const NEGATIVE_STARS = 2;
/** One dislike never outweighs one purchase. */
const DISLIKE_POINTS = -4;
const DAY_MS = 24 * 60 * 60_000;

/** Half the points are left after each half-life. A date in the future counts as now. */
export const decay = (points: number, at: Date, halfLifeDays: number, now: Date) =>
  points * 0.5 ** (Math.max(0, now.getTime() - at.getTime()) / DAY_MS / halfLifeDays);

/** 0 to 1: each further point adds less, so a very active customer is not treated as infinitely interested. */
export const normalise = (value: number) => (value <= 0 ? 0 : 1 - Math.exp(-value / 10));

export function productInterest(activity: ProductActivity, config: Pick<RecommendationConfig, 'eventPoints' | 'halfLifeDays' | 'notInterestedDays'>, now: Date): ProductInterest {
  const { eventPoints: p, halfLifeDays: h } = config;
  const { views, searchedAt, wishlistedAt, inCartAt, purchasedAt, rating, notInterestedAt } = activity;
  const strongest = Math.max(
    views ? decay(views.count >= REPEATED_VIEWS ? p.repeatedView : p.view, views.lastAt, h.browsing, now) : 0,
    searchedAt ? decay(p.search, searchedAt, h.browsing, now) : 0,
    wishlistedAt ? decay(p.wishlist, wishlistedAt, h.intent, now) : 0,
    inCartAt ? decay(p.cart, inCartAt, h.intent, now) : 0,
    purchasedAt ? decay(p.purchase, purchasedAt, h.purchase, now) : 0,
  );
  const liked = rating !== undefined && rating.stars >= POSITIVE_STARS;
  const disliked = rating !== undefined && rating.stars <= NEGATIVE_STARS;
  const dismissed = notInterestedAt !== undefined && now.getTime() - notInterestedAt.getTime() < config.notInterestedDays * DAY_MS;
  const rejected = disliked || dismissed;
  return {
    productId: activity.productId,
    value: rejected ? 0 : Math.min(MAX_INTEREST, strongest + (liked ? decay(p.positiveRating, rating.at, h.purchase, now) : 0)),
    dislike: rejected ? decay(DISLIKE_POINTS, dismissed ? notInterestedAt : rating!.at, h.intent, now) : 0,
    rejected,
    purchased: purchasedAt !== undefined,
  };
}

/** Interest per category and per brand, 0 to 1. A dislike lowers a group but never below zero, so it hides nothing by itself. */
export function groupInterest(interests: readonly ProductInterest[], groupsOf: (productId: string) => readonly string[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const interest of interests) for (const group of groupsOf(interest.productId)) totals.set(group, (totals.get(group) ?? 0) + interest.value + interest.dislike);
  return new Map([...totals].map(([group, total]) => [group, normalise(total)]));
}

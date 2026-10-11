/**
 * Loyalty arithmetic in integer cents and whole points, so no floating point is involved.
 *
 * Earning:    100.00 SAR of eligible products = 20 points, i.e. one point per 5.00 SAR (500 cents).
 * Redemption: 10 points = 1.00 SAR, i.e. one point is worth 0.10 SAR (10 cents).
 *
 * Points are whole numbers. A fractional result is truncated (never rounded up), so a customer is
 * never credited with points they did not fully earn. See docs/loyalty/loyalty-points.md.
 */
export const EARN_POINTS_PER_100 = 20;
export const EARN_CENTS_PER_POINT = 10_000 / EARN_POINTS_PER_100;
export const POINT_VALUE_CENTS = 10;
export const POINTS_PER_CURRENCY_UNIT = 100 / POINT_VALUE_CENTS;

/** Points earned for an eligible product amount (products after product discounts, no delivery). */
export function pointsEarnedFor(eligibleCents: number): number {
  if (!Number.isFinite(eligibleCents) || eligibleCents <= 0) return 0;
  return Math.floor(eligibleCents / EARN_CENTS_PER_POINT);
}

/** Monetary value of whole points, in cents. */
export function pointsValueCents(points: number): number {
  return points * POINT_VALUE_CENTS;
}

/** The most points that may be spent: never more than the balance or than the payable amount covers. */
export function maxRedeemablePoints(balance: number, payableCents: number): number {
  if (balance <= 0 || payableCents <= 0) return 0;
  return Math.min(balance, Math.floor(payableCents / POINT_VALUE_CENTS));
}

export function toCents(amount: { toString(): string } | number): number {
  return Math.round(Number(amount.toString()) * 100);
}

export function centsToDecimalString(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function centsToAmount(cents: number): number {
  return cents / 100;
}

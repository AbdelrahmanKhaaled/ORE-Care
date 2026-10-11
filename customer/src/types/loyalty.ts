/** Shapes from the authenticated `/loyalty` endpoints (backend `loyalty.types.ts`). */
export type LoyaltyTransactionType = "EARN" | "REDEEM" | "REVERSAL";

export interface LoyaltyRates {
  /** Spending this much on products earns `earnPoints`. */
  earnSpendAmount: number;
  earnPoints: number;
  /** What one point is worth at checkout. */
  pointValue: number;
  pointsPerCurrencyUnit: number;
}

export interface LoyaltySummary {
  balance: number;
  balanceValue: number;
  currency: string;
  rates: LoyaltyRates;
}

export interface LoyaltyTransaction {
  id: string;
  type: LoyaltyTransactionType;
  pointsDelta: number;
  balanceAfter: number;
  monetaryAmount: number | null;
  description: string;
  order: { id: string; orderNumber: string } | null;
  /** For a REVERSAL, the type of the entry it cancelled. */
  reversedType: LoyaltyTransactionType | null;
  createdAt: string;
}

export interface LoyaltyTransactionPage {
  items: LoyaltyTransaction[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

/** `POST /orders/preview` → `loyalty`: what the backend allows and applies on this order. */
export interface CheckoutLoyaltyQuote {
  availablePoints: number;
  maxRedeemablePoints: number;
  pointsApplied: number;
  discountAmount: number;
  pointValue: number;
  /** Points this order earns once it is delivered. */
  pointsToEarn: number;
}

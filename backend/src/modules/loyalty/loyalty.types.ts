import type { LoyaltyTransactionType } from '../../generated/prisma/enums.js';

export interface LoyaltyRates {
  /** Spending this much on eligible products earns `earnPoints`. */
  earnSpendAmount: number;
  earnPoints: number;
  /** Value of one point. */
  pointValue: number;
  /** Points needed for one currency unit. */
  pointsPerCurrencyUnit: number;
}

export interface LoyaltySummaryResponse {
  balance: number;
  /** What the balance is worth at checkout. */
  balanceValue: number;
  currency: string;
  rates: LoyaltyRates;
}

export interface LoyaltyOrderRef {
  id: string;
  orderNumber: string;
}

export interface LoyaltyTransactionResponse {
  id: string;
  type: LoyaltyTransactionType;
  pointsDelta: number;
  balanceAfter: number;
  monetaryAmount: number | null;
  description: string;
  order: LoyaltyOrderRef | null;
  /** For a REVERSAL, the type of the entry it cancelled. */
  reversedType: LoyaltyTransactionType | null;
  createdAt: Date | string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedLoyaltyTransactions {
  items: LoyaltyTransactionResponse[];
  pagination: Pagination;
}

export interface AdminLoyaltyCustomerRef {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
}

export interface AdminLoyaltyTransactionResponse extends LoyaltyTransactionResponse {
  customer: AdminLoyaltyCustomerRef;
}

export interface AdminLoyaltyCustomerSummary {
  customer: AdminLoyaltyCustomerRef;
  balance: number;
  balanceValue: number;
}

export interface AdminLoyaltyCustomerDetail extends AdminLoyaltyCustomerSummary {
  currency: string;
  totals: {
    earned: number;
    redeemed: number;
    reversed: number;
  };
}

export interface PaginatedAdminLoyaltyCustomers {
  items: AdminLoyaltyCustomerSummary[];
  pagination: Pagination;
  currency: string;
}

export interface PaginatedAdminLoyaltyTransactions {
  items: AdminLoyaltyTransactionResponse[];
  pagination: Pagination;
  currency: string;
}

/** What checkout shows and enforces for points on one order. */
export interface CheckoutLoyaltyQuote {
  availablePoints: number;
  maxRedeemablePoints: number;
  pointsApplied: number;
  discountAmount: number;
  pointValue: number;
  /** Points this order will earn once it is delivered. */
  pointsToEarn: number;
}

export interface LoyaltyOrderSource {
  id: string;
  userId: string;
  orderNumber: string;
  subtotalAmount: { toString(): string };
  discountAmount: { toString(): string };
}

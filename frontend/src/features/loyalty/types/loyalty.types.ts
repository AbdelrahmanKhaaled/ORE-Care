export type {
  LoyaltyCustomerDetail,
  LoyaltyCustomerSummary,
  LoyaltyTransactionItem,
  LoyaltyTransactionType,
} from "@/types/admin";

/** Ledger filter form state; empty strings mean "any". Dates are `YYYY-MM-DD` in UTC. */
export interface LoyaltyTransactionFilterValues {
  search: string;
  type: "" | "EARN" | "REDEEM" | "REVERSAL";
  from: string;
  to: string;
}

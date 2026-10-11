import type { LoyaltyTransactionListQuery } from "@/services/api/loyalty.api";
import type {
  LoyaltyTransactionFilterValues,
  LoyaltyTransactionItem,
  LoyaltyTransactionType,
} from "../types/loyalty.types";

export const LOYALTY_TYPE_LABEL: Record<LoyaltyTransactionType, string> = {
  EARN: "Earned",
  REDEEM: "Redeemed",
  REVERSAL: "Reversed",
};

export const EMPTY_LOYALTY_FILTERS: LoyaltyTransactionFilterValues = { search: "", type: "", from: "", to: "" };

export function formatPoints(points: number): string {
  return `${points.toLocaleString()} ${Math.abs(points) === 1 ? "point" : "points"}`;
}

/** "+80 points" / "-200 points". */
export function formatPointsDelta(delta: number): string {
  return `${delta > 0 ? "+" : delta < 0 ? "-" : ""}${formatPoints(Math.abs(delta))}`;
}

/** What happened, in the admin's words: a reversal of a redemption gave points back. */
export function loyaltyEntryLabel(entry: Pick<LoyaltyTransactionItem, "type" | "reversedType">): string {
  if (entry.type === "EARN") return "Order delivered";
  if (entry.type === "REDEEM") return "Used on order";
  return entry.reversedType === "REDEEM" ? "Points returned (order cancelled)" : "Earned points reversed";
}

export function hasActiveLoyaltyFilters(filters: LoyaltyTransactionFilterValues): boolean {
  return Object.values(filters).some((value) => value.trim() !== "");
}

/** Whole UTC days, matching how the backend stores timestamps. */
export function toLoyaltyTransactionQuery(
  filters: Omit<LoyaltyTransactionFilterValues, "search">,
  search: string
): Omit<LoyaltyTransactionListQuery, "page" | "limit" | "userId"> {
  const term = search.trim();
  return {
    ...(term && { search: term }),
    ...(filters.type && { type: filters.type }),
    ...(filters.from && { from: `${filters.from}T00:00:00.000Z` }),
    ...(filters.to && { to: `${filters.to}T23:59:59.999Z` }),
  };
}

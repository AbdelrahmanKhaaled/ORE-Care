import type { LoyaltyTransaction } from "@/types/loyalty";

export const LOYALTY_PATH = "/account/points";
export const LOYALTY_PAGE_SIZE = 20;

const pointsFormatter = new Intl.NumberFormat("en");

/** "1,250 points", "1 point" */
export function formatPoints(points: number): string {
  return `${pointsFormatter.format(points)} ${Math.abs(points) === 1 ? "point" : "points"}`;
}

/** "+80 points", "-200 points" */
export function formatPointsDelta(points: number): string {
  return `${points > 0 ? "+" : "-"}${formatPoints(Math.abs(points))}`;
}

/** What happened, in the customer's words. */
export function transactionLabel(transaction: Pick<LoyaltyTransaction, "type" | "reversedType">): string {
  if (transaction.type === "EARN") return "Order delivered";
  if (transaction.type === "REDEEM") return "Used on order";
  return transaction.reversedType === "REDEEM" ? "Points returned" : "Order reversal";
}

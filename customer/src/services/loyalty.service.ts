import { api, unwrap } from "@/services/api";
import type { LoyaltySummary, LoyaltyTransactionPage } from "@/types/loyalty";

/** `GET /loyalty`: the signed-in customer's points balance and its value. */
export async function getLoyaltySummary(): Promise<LoyaltySummary> {
  const response = await api.get("/loyalty");
  return unwrap<LoyaltySummary>(response.data);
}

/** `GET /loyalty/transactions?page=&limit=`: points history, newest first. */
export async function getLoyaltyTransactions(params: { page: number; limit: number }): Promise<LoyaltyTransactionPage> {
  const response = await api.get("/loyalty/transactions", { params });
  return unwrap<LoyaltyTransactionPage>(response.data);
}

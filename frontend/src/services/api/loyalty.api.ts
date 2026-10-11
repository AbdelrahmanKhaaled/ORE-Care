import { get } from "./client";
import type {
  LoyaltyCustomerDetail,
  LoyaltyCustomersResponse,
  LoyaltyTransactionsResponse,
  LoyaltyTransactionType,
} from "@/types/admin";

export interface LoyaltyCustomerListQuery {
  page?: number;
  limit?: number;
  /** Customer name, phone or email. */
  search?: string;
}

export interface LoyaltyTransactionListQuery {
  page?: number;
  limit?: number;
  /** Customer name, phone, email or order number. */
  search?: string;
  userId?: string;
  type?: LoyaltyTransactionType;
  /** ISO timestamps, inclusive. */
  from?: string;
  to?: string;
}

/** Read-only: points change only through orders, so there is no adjustment endpoint. */
export async function getLoyaltyCustomers(query?: LoyaltyCustomerListQuery): Promise<LoyaltyCustomersResponse> {
  return get<LoyaltyCustomersResponse>("/admin/loyalty/customers", query as Record<string, unknown>);
}

export async function getLoyaltyCustomer(userId: string): Promise<LoyaltyCustomerDetail> {
  return get<LoyaltyCustomerDetail>(`/admin/loyalty/customers/${userId}`);
}

export async function getLoyaltyTransactions(query?: LoyaltyTransactionListQuery): Promise<LoyaltyTransactionsResponse> {
  return get<LoyaltyTransactionsResponse>("/admin/loyalty/transactions", query as Record<string, unknown>);
}

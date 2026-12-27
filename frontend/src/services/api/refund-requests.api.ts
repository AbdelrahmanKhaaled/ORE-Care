import { get, patch, post } from "./client";
import { api } from "@/services/api";
import type { AfterSalesRequestType, InspectionOutcome, RefundRequest, RefundRequestStatus, RefundRequestsResponse } from "@/types/admin";

export interface RefundRequestListQuery {
  status?: RefundRequestStatus;
  orderId?: string;
  requestType?: AfterSalesRequestType;
  /** "true": the manual-review queue. */
  reviewRequired?: "true" | "false";
  page?: number;
  limit?: number;
}

export type RefundDecisionInput =
  | { status: "APPROVED"; note?: string; approvedAmount?: number }
  | { status: "REJECTED"; note: string };

export type RefundResultInput =
  | { outcome: "REFUNDED"; payoutReference: string; confirmPayoutCompleted: true; note?: string }
  | { outcome: "FAILED" | "UNKNOWN"; error: string; note?: string };

const BASE = "/orders/admin/refund-requests";

export function getRefundRequests(query?: RefundRequestListQuery) {
  return get<RefundRequestsResponse>(BASE, query as Record<string, unknown>);
}

export function decideRefundRequest(id: string, input: RefundDecisionInput) {
  return patch<RefundRequest>(`${BASE}/${id}`, input);
}

/** Starts the (manual) payout attempt: APPROVED | FAILED -> PROCESSING. Approval itself never returns money. */
export function processRefundRequest(id: string, note?: string) {
  return post<RefundRequest>(`${BASE}/${id}/process`, { note });
}

export interface PayoutDestination { payoutMethod: string | null; destination: string; payoutMask: string | null }

/** Decrypts the customer's payout destination. Audited by the server; the value is shown once and never cached. */
export function revealPayoutDestination(id: string) {
  return get<PayoutDestination>(`${BASE}/${id}/payout-destination`);
}

export function recordRefundResult(id: string, input: RefundResultInput) {
  return post<RefundRequest>(`${BASE}/${id}/result`, input);
}

export interface InspectionInput {
  items: Array<{ orderItemId: string; receivedQuantity: number; inspectionOutcome: InspectionOutcome }>;
  note?: string;
}

/** Records the item-level receipt and inspection of returned goods (once). Resellable units are recorded for the ERP restock. */
export function recordInspection(id: string, input: InspectionInput) {
  return post<RefundRequest>(`${BASE}/${id}/inspection`, input);
}

/** APPROVED + inspected exchange -> EXCHANGED. Moves no money and no stock. */
export function completeExchange(id: string, note?: string) {
  return post<RefundRequest>(`${BASE}/${id}/exchange/complete`, note ? { note } : {});
}

/** Private evidence photo (admin, audited) as an object URL for viewing. */
export async function fetchEvidenceUrl(requestId: string, evidenceId: string): Promise<string> {
  const response = await api.get<Blob>(`${BASE}/${requestId}/evidence/${evidenceId}`, { responseType: "blob" });
  return URL.createObjectURL(response.data);
}

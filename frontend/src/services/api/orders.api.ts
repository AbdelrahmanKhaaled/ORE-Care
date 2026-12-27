import { get, patch, post, put } from "./client";
import type {
  OperationalTimelineEntry,
  AdminOrdersResponse,
  OrderDetail,
  OrderStatus,
  ShipmentQuoteRequest,
  ShippingOption,
} from "@/types/admin";

export interface OrderListQuery {
  fulfillmentType?: "DELIVERY" | "PICKUP";
  page?: number;
  limit?: number;
  /** Order number, customer name or customer phone. */
  search?: string;
  status?: OrderStatus;
  /** ISO date-time bounds on the placed date. */
  from?: string;
  to?: string;
}

/** CANCELLED is only accepted while the order is PENDING; the rest follow the delivery flow. */
export type AdminOrderTransition = "CONFIRMED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "READY_FOR_PICKUP" | "PICKED_UP";

export interface UpdateOrderStatusInput {
  status: AdminOrderTransition;
  /** Customer-visible note (tracking + notification). */
  note?: string;
  /** Required by the API when status is CANCELLED (one of GET /admin/orders/cancellation-reasons); refused otherwise. */
  reasonCode?: string;
}

/** A cancellation reason the backend accepts, with its localized label (never hardcoded in the dashboard). */
export interface CancellationReason {
  code: string;
  label: { en: string; ar: string };
  policy: string;
  requiresNote: boolean;
}

export function getCancellationReasons(): Promise<CancellationReason[]> {
  return get<CancellationReason[]>("/admin/orders/cancellation-reasons");
}

export async function getOrders(query?: OrderListQuery): Promise<AdminOrdersResponse> {
  return get<AdminOrdersResponse>("/admin/orders", query as Record<string, unknown>);
}

export async function getOrderById(id: string): Promise<OrderDetail> {
  return get<OrderDetail>(`/admin/orders/${id}`);
}

export async function updateOrderStatus(id: string, input: UpdateOrderStatusInput): Promise<OrderDetail> {
  return patch<OrderDetail>(`/admin/orders/${id}/status`, input);
}

export function savePickup(id: string, branchId: string, estimatedReadyAt?: string) {
  return put<OrderDetail>(`/orders/${id}/pickup`, { branchId, estimatedReadyAt });
}

/* ---- Logestechs shipping (staff only; the provider key never leaves the backend) ---- */

export function getShippingRegions() {
  return get<ShippingOption[]>("/orders/admin/shipping/regions");
}
export function getShippingCities(regionId: number) {
  return get<ShippingOption[]>(`/orders/admin/shipping/regions/${regionId}/cities`);
}
export function getShippingVillages(cityId: number) {
  return get<ShippingOption[]>(`/orders/admin/shipping/cities/${cityId}/villages`);
}
export function getShippingParcelTypes() {
  return get<Array<ShippingOption & { weight: number | null; length: number | null; width: number | null; height: number | null }>>(
    "/orders/admin/shipping/parcel-types");
}
export function getShippingServiceTypes() {
  return get<ShippingOption[]>("/orders/admin/shipping/service-types");
}
export function getShippingVehicleTypes() {
  return get<ShippingOption[]>("/orders/admin/shipping/vehicle-types");
}
/** Logestechs shipment actions; the backend owns the provider call, idempotency and lifecycle checks, and returns the refreshed order. */
export const createShipment = (orderId: string) => post<OrderDetail>(`/orders/${orderId}/shipment`, {});
export const syncShipmentStatus = (orderId: string) => post<OrderDetail>(`/orders/${orderId}/shipment/sync-status`, {});
export const cancelShipment = (orderId: string) => post<OrderDetail>(`/orders/${orderId}/shipment/cancel`, {});
export const linkShipment = (orderId: string, identifier: { id?: string; barcode?: string; invoice?: string }) =>
  post<OrderDetail>(`/orders/${orderId}/shipment/link`, identifier);
/** Server validates every provider ID and calls Logestechs; returns the refreshed order. */
export function calculateShippingCost(orderId: string, input: ShipmentQuoteRequest) {
  return post<OrderDetail>(`/orders/${orderId}/shipment-cost`, input);
}

/* ---- Order lifecycle operations (administrators) ---- */

export function getOrderTimeline(orderId: string) {
  return get<{ orderId: string; orderNumber: string; entries: OperationalTimelineEntry[] }>(`/orders/${orderId}/timeline`);
}

/** Retries a DEAD / CANCELLED background job (handlers re-check the order state; audited). */
export function retryJob(jobId: string) {
  return post<{ id: string; status: string }>(`/orders/admin/jobs/${jobId}/retry`, {});
}

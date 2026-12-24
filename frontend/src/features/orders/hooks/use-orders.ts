"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getOrders, getOrderById, type OrderListQuery } from "@/services/api/orders.api";
import { adminKeys } from "@/lib/query-keys";
import type { AdminOrdersResponse, OrderDetail } from "@/types/admin";

export function useOrders(query: OrderListQuery) {
  return useQuery<AdminOrdersResponse>({
    queryKey: adminKeys.orders.list(query),
    queryFn: () => getOrders(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

/** INBUCO approval arrives by webhook with no push channel to the dashboard, so a waiting order is re-read periodically. */
export const ERP_APPROVAL_POLL_MS = 30_000;

export function isAwaitingErpApproval(order: Pick<OrderDetail, "status" | "erpApproval"> | undefined): boolean {
  return order?.status === "CONFIRMED" && order.erpApproval?.status === "PENDING";
}

export function useOrderDetail(id: string | null) {
  return useQuery<OrderDetail>({
    queryKey: adminKeys.orders.detail(id),
    queryFn: () => getOrderById(id as string),
    enabled: Boolean(id),
    refetchOnWindowFocus: true,
    refetchInterval: (query) => (isAwaitingErpApproval(query.state.data) ? ERP_APPROVAL_POLL_MS : false),
  });
}

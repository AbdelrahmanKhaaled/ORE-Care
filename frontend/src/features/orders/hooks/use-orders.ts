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

export function useOrderDetail(id: string | null) {
  return useQuery<OrderDetail>({
    queryKey: adminKeys.orders.detail(id),
    queryFn: () => getOrderById(id as string),
    enabled: Boolean(id),
  });
}

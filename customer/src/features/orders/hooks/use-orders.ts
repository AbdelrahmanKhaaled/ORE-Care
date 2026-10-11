"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ORDERS_PAGE_SIZE } from "@/features/orders/lib/orders";
import { queryKeys } from "@/lib/query-keys";
import { cancelOrder, getOrders, reorder, reviewOrder } from "@/services/order.service";
import { useAuthStore } from "@/stores/auth.store";
import type { OrderDetail, OrderReviewInput, OrderScope } from "@/types/order";

/** One page of the customer's own orders; the previous page stays visible while the next loads. */
export function useOrders(scope: OrderScope, page: number) {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  return useQuery({
    queryKey: queryKeys.customer.orderList(scope, page),
    queryFn: () => getOrders({ scope, page, limit: ORDERS_PAGE_SIZE }),
    enabled: authenticated,
    placeholderData: keepPreviousData,
  });
}

/** The backend answers with the updated order: cache it, and refresh every list. */
function useOrderMutation<TInput>(orderId: string, mutate: (input: TInput) => Promise<OrderDetail>, onSaved?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: mutate,
    onSuccess: (order) => {
      client.setQueryData(queryKeys.customer.order(orderId), order);
      void client.invalidateQueries({ queryKey: [...queryKeys.customer.orders(), "list"] });
      onSaved?.();
    },
  });
}

export function useCancelOrder(orderId: string) {
  return useOrderMutation<void>(orderId, () => cancelOrder(orderId));
}

/** `POST /orders/:id/reorder`: the response carries the updated cart, so it is cached at once. */
export function useReorder(orderId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => reorder(orderId),
    onSuccess: (result) => {
      client.setQueryData(queryKeys.customer.cart(), result.cart);
      void client.invalidateQueries({ queryKey: queryKeys.customer.checkoutPreviewAll() });
    },
  });
}

/** An order rating is also published as a review of each product in it, so their ratings and reviews refresh too. */
export function useReviewOrder(orderId: string) {
  const client = useQueryClient();
  return useOrderMutation<OrderReviewInput>(
    orderId,
    (input) => reviewOrder(orderId, input),
    () => void client.invalidateQueries({ queryKey: queryKeys.catalog.all }),
  );
}

"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { emptied, withoutItem } from "@/features/cart/lib/cart";
import { queryKeys } from "@/lib/query-keys";
import {
  addCartItem,
  applyCoupon,
  clearCart,
  getCart,
  removeCartItem,
  removeCoupon,
  updateCartItem,
} from "@/services/cart.service";
import { useAuthStore } from "@/stores/auth.store";
import type { Cart } from "@/types/cart";

const cartMutationKey = ["customer", "cart", "mutation"] as const;

/** The signed-in customer's cart; guests never request it. */
export function useCart() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  return useQuery({
    queryKey: queryKeys.customer.cart(),
    queryFn: getCart,
    enabled: authenticated,
    staleTime: 60_000,
  });
}

/** True while any cart change is in flight, so checkout waits for the server's final cart. */
export function useCartMutating(): boolean {
  return useIsMutating({ mutationKey: cartMutationKey }) > 0;
}

/**
 * Every cart endpoint returns the full cart, so the response replaces the cache and the badge
 * updates at once. When other cart changes are still running their responses may arrive out of
 * order, so the cart is refetched instead of trusting a possibly older snapshot.
 */
function applyServerCart(client: QueryClient, cart: Cart) {
  if (client.isMutating({ mutationKey: cartMutationKey }) > 1) {
    void client.invalidateQueries({ queryKey: queryKeys.customer.cart() });
    return;
  }
  client.setQueryData(queryKeys.customer.cart(), cart);
}

function refetchCart(client: QueryClient) {
  return client.invalidateQueries({ queryKey: queryKeys.customer.cart() });
}

/** Snapshot-and-replace for optimistic changes; an in-flight refetch must not overwrite them. */
async function optimistic(client: QueryClient, update: (cart: Cart) => Cart) {
  await client.cancelQueries({ queryKey: queryKeys.customer.cart() });
  const previous = client.getQueryData<Cart>(queryKeys.customer.cart());
  if (previous) client.setQueryData(queryKeys.customer.cart(), update(previous));
  return { previous };
}

/** Adds a product to the cart (lines are per product; INBUCO products have no variants). */
export function useAddToCart() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: cartMutationKey,
    mutationFn: (input: { productId: string; quantity: number }) => addCartItem(input),
    onSuccess: (cart) => applyServerCart(client, cart),
  });
}

/**
 * Sets a line's quantity. Not optimistic: stock is checked by the server, so the cart only changes
 * once it accepts. A rejection (stock, limit, line gone) refetches the cart so stale data is replaced.
 */
export function useUpdateCartItem() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: cartMutationKey,
    mutationFn: (input: { itemId: string; quantity: number }) => updateCartItem(input.itemId, input.quantity),
    onSuccess: (cart) => applyServerCart(client, cart),
    onError: () => void refetchCart(client),
  });
}

/** Removes a line optimistically and restores it if the server refuses. */
export function useRemoveCartItem() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: cartMutationKey,
    mutationFn: (itemId: string) => removeCartItem(itemId),
    onMutate: (itemId) => optimistic(client, (cart) => withoutItem(cart, itemId)),
    onSuccess: (cart) => applyServerCart(client, cart),
    onError: (_error, _itemId, context) => {
      if (context?.previous) client.setQueryData(queryKeys.customer.cart(), context.previous);
      void refetchCart(client);
    },
  });
}

/** Empties the cart optimistically (after the customer confirms) and restores it on failure. */
export function useClearCart() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: cartMutationKey,
    mutationFn: () => clearCart(),
    onMutate: () => optimistic(client, emptied),
    onSuccess: (cart) => applyServerCart(client, cart),
    onError: (_error, _variables, context) => {
      if (context?.previous) client.setQueryData(queryKeys.customer.cart(), context.previous);
      void refetchCart(client);
    },
  });
}

/**
 * Applies a coupon code. Not optimistic: only the server knows whether the code is valid. A refusal
 * leaves the cart untouched, except that the checkout quote is refreshed in case it was cached.
 */
export function useApplyCoupon() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: cartMutationKey,
    mutationFn: (code: string) => applyCoupon(code),
    onSuccess: (cart) => {
      applyServerCart(client, cart);
      void client.invalidateQueries({ queryKey: queryKeys.customer.checkoutPreviewAll() });
    },
  });
}

/** Removes the cart's coupon; a failure refetches so the page shows the server's state. */
export function useRemoveCoupon() {
  const client = useQueryClient();
  return useMutation({
    mutationKey: cartMutationKey,
    mutationFn: () => removeCoupon(),
    onSuccess: (cart) => {
      applyServerCart(client, cart);
      void client.invalidateQueries({ queryKey: queryKeys.customer.checkoutPreviewAll() });
    },
    onError: () => void refetchCart(client),
  });
}

/** Fresh cart from the server, bypassing the cache; used to re-validate before checkout. */
export function fetchFreshCart(client: QueryClient) {
  return client.fetchQuery({ queryKey: queryKeys.customer.cart(), queryFn: getCart, staleTime: 0 });
}

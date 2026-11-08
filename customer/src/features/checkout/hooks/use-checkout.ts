"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { emptied } from "@/features/cart/lib/cart";
import { queryKeys } from "@/lib/query-keys";
import {
  createAddress,
  deleteAddress,
  getAddresses,
  getDeliveryAreas,
  setDefaultAddress,
  updateAddress,
} from "@/services/address.service";
import { getOrder, placeOrder, previewOrder } from "@/services/order.service";
import { useAuthStore } from "@/stores/auth.store";
import { isApiError } from "@/types/api-error";
import type { Address, AddressInput } from "@/types/address";
import type { Cart } from "@/types/cart";
import type { OrderDetail, PlaceOrderInput } from "@/types/order";

function useAuthenticated() {
  return useAuthStore((state) => state.status === "authenticated");
}

export function useAddresses() {
  const authenticated = useAuthenticated();
  return useQuery({ queryKey: queryKeys.customer.addresses(), queryFn: getAddresses, enabled: authenticated });
}

/** Cities and areas rarely change, so they are cached for the session. */
export function useDeliveryAreas(enabled = true) {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.deliveryAreas(),
    queryFn: getDeliveryAreas,
    enabled: authenticated && enabled,
    staleTime: 30 * 60_000,
  });
}

/** Creates or edits an address; the saved address is merged into the cached list. */
export function useSaveAddress() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string | null; values: AddressInput }) =>
      input.id ? updateAddress(input.id, input.values) : createAddress(input.values),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.customer.addresses() }),
  });
}

/** Deletes an address. Not optimistic: the backend may promote a new default, so the list is refetched. */
export function useDeleteAddress() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAddress(id),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.customer.addresses() }),
  });
}

/** Makes an address the default; the backend clears the previous one, so the list is refetched. */
export function useSetDefaultAddress() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => setDefaultAddress(id),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.customer.addresses() }),
  });
}

/**
 * The backend's own pricing for the current cart, address and points. Never retried automatically:
 * stock and address problems need the customer, and the key changes when the cart does.
 * Toggling points keeps the previous pricing on screen (as placeholder data) while the new one loads.
 */
export function useOrderPreview(addressId: string | null, cartSignature: string, loyaltyPoints = 0, fulfillmentType: "DELIVERY" | "PICKUP" = "DELIVERY") {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: [...queryKeys.customer.checkoutPreview(addressId ?? "", cartSignature, loyaltyPoints), fulfillmentType],
    queryFn: () => fulfillmentType === "PICKUP" ? previewOrder(undefined, loyaltyPoints, "PICKUP") : previewOrder(addressId as string, loyaltyPoints),
    enabled: authenticated && (fulfillmentType === "PICKUP" || addressId !== null) && cartSignature !== "",
    retry: (count, error) => !isApiError(error) || error.status >= 500 ? count < 1 : false,
    staleTime: 0,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === addressId && previousQuery.queryKey[3] === cartSignature && previousQuery.queryKey[5] === fulfillmentType ? previous : undefined,
  });
}

/**
 * Places the order. The backend removes the ordered lines from the cart, so the cached cart is
 * emptied at once (badge goes to 0) and refetched; the new order is cached for the success page.
 */
export function usePlaceOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaceOrderInput) => placeOrder(input),
    onSuccess: (order: OrderDetail) => {
      client.setQueryData(queryKeys.customer.order(order.id), order);
      client.setQueryData<Cart>(queryKeys.customer.cart(), (cart) => (cart ? emptied(cart) : cart));
      void client.invalidateQueries({ queryKey: queryKeys.customer.cart() });
      void client.invalidateQueries({ queryKey: queryKeys.customer.orders(), exact: false, refetchType: "none" });
      void client.invalidateQueries({ queryKey: queryKeys.customer.loyalty() });
      client.removeQueries({ queryKey: ["customer", "checkout-preview"] });
    },
  });
}

export function useOrder(orderId: string) {
  const authenticated = useAuthenticated();
  return useQuery({
    queryKey: queryKeys.customer.order(orderId),
    queryFn: () => getOrder(orderId),
    enabled: authenticated,
    retry: (count, error) => (isApiError(error) && (error.status === 404 || error.status === 422) ? false : count < 1),
  });
}

export function addressById(addresses: Address[] | undefined, id: string | null): Address | null {
  return addresses?.find((address) => address.id === id) ?? null;
}

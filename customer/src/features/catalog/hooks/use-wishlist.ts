"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { queryKeys } from "@/lib/query-keys";
import { notifyError } from "@/lib/notify";
import { addToWishlist, getWishlist, removeFromWishlist } from "@/services/wishlist.service";
import { useAuthStore } from "@/stores/auth.store";
import { isApiError } from "@/types/api-error";
import type { Wishlist } from "@/types/wishlist";

/** Saved product ids for the signed-in customer; guests never request the wishlist. */
export function useWishlistIds() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  const query = useQuery({
    queryKey: queryKeys.customer.wishlist(),
    queryFn: getWishlist,
    enabled: authenticated,
    staleTime: 5 * 60_000,
  });
  const ids = useMemo(() => new Set(query.data?.items.map((item) => item.productId) ?? []), [query.data]);
  return { ids, ready: authenticated && query.isSuccess };
}

/** The full wishlist for its own page; refetched on every visit so prices and stock are current. */
export function useWishlist() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  return useQuery({
    queryKey: queryKeys.customer.wishlist(),
    queryFn: getWishlist,
    enabled: authenticated,
    refetchOnMount: "always",
  });
}

interface ToggleVariables {
  productId: string;
  saved: boolean;
}

/** Optimistic heart toggle; the server's updated wishlist replaces the guess once it answers. */
export function useToggleWishlist() {
  const client = useQueryClient();
  const key = queryKeys.customer.wishlist();

  return useMutation({
    mutationFn: ({ productId, saved }: ToggleVariables) => (saved ? removeFromWishlist(productId) : addToWishlist(productId)),
    onMutate: async ({ productId, saved }) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<Wishlist>(key);
      if (previous) {
        const items = saved
          ? previous.items.filter((item) => item.productId !== productId)
          : [{ productId } as Wishlist["items"][number], ...previous.items];
        client.setQueryData<Wishlist>(key, { items, totalItems: items.length });
      }
      return { previous };
    },
    onError: (error, _variables, context) => {
      if (context?.previous) client.setQueryData(key, context.previous);
      // 409 (already saved) and 404 (already removed) mean another tab got there first.
      if (isApiError(error) && (error.status === 409 || error.status === 404)) {
        void client.invalidateQueries({ queryKey: key });
        return;
      }
      notifyError(error, "We couldn't update your wishlist. Please try again.");
    },
    onSuccess: (wishlist) => {
      client.setQueryData(key, wishlist);
    },
  });
}

"use client";

import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query-keys";
import { listProductReviews } from "@/services/reviews.service";

/** How many of the newest published reviews the product page carousel shows. */
export const PRODUCT_REVIEWS_LIMIT = 12;

export function useProductReviews(productId: string) {
  return useQuery({
    queryKey: queryKeys.catalog.productReviews(productId),
    queryFn: () => listProductReviews(productId, { page: 1, limit: PRODUCT_REVIEWS_LIMIT, sort: "newest" }),
    staleTime: 60_000,
  });
}

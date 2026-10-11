"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import {
  createCoupon,
  getCoupon,
  getCouponRedemptions,
  getCoupons,
  setCouponActive,
  updateCoupon,
  type CouponListQuery,
  type CouponRedemptionListQuery,
} from "@/services/api/coupons.api";
import type { CouponPayload } from "@/types/admin";
import { isApiError } from "@/types/api-error";

export function useCoupons(query: CouponListQuery) {
  return useQuery({
    queryKey: adminKeys.coupons.list(query),
    queryFn: () => getCoupons(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

export function useCoupon(id: string) {
  return useQuery({
    queryKey: adminKeys.coupons.detail(id),
    queryFn: () => getCoupon(id),
    staleTime: 1000 * 30,
  });
}

export function useCouponRedemptions(query: CouponRedemptionListQuery) {
  return useQuery({
    queryKey: adminKeys.coupons.redemptions(query),
    queryFn: () => getCouponRedemptions(query),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 30,
  });
}

/** Field and conflict errors are shown on the form, so only unexpected failures raise a toast. */
function isFormError(error: unknown): boolean {
  return isApiError(error) && (error.status === 409 || error.status === 422);
}

export function useCreateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CouponPayload) => createCoupon(payload),
    onSuccess: (coupon) => {
      notifySuccess(`Coupon ${coupon.code} created`);
      queryClient.invalidateQueries({ queryKey: adminKeys.coupons.all });
    },
    onError: (error) => {
      if (!isFormError(error)) notifyError(error, "Failed to create coupon");
    },
  });
}

export function useUpdateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: CouponPayload }) => updateCoupon(id, payload),
    onSuccess: (coupon) => {
      notifySuccess(`Coupon ${coupon.code} updated`);
      queryClient.setQueryData(adminKeys.coupons.detail(coupon.id), coupon);
      queryClient.invalidateQueries({ queryKey: adminKeys.coupons.all });
    },
    onError: (error) => {
      if (!isFormError(error)) notifyError(error, "Failed to update coupon");
    },
  });
}

export function useSetCouponActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => setCouponActive(id, isActive),
    onSuccess: (coupon) => {
      notifySuccess(coupon.isActive ? `Coupon ${coupon.code} enabled` : `Coupon ${coupon.code} disabled`);
      queryClient.setQueryData(adminKeys.coupons.detail(coupon.id), coupon);
      queryClient.invalidateQueries({ queryKey: adminKeys.coupons.all });
    },
    onError: (error) => notifyError(error, "Failed to change the coupon status"),
  });
}

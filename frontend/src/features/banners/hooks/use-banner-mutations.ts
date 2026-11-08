"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createBanner, deleteBanner, reorderBanners, updateBanner, type BannerInput } from "@/services/api/banners.api";
import { notifyError, notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import type { BannerItem } from "@/types/admin";
import type { BannerFormValues } from "../types/banner.types";
import { bannerTitle, toBannerPayload } from "../utils/banner-form";

function useInvalidateBanners() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: adminKeys.banners.all });
}

export function useCreateBanner() {
  const invalidate = useInvalidateBanners();
  return useMutation({
    mutationFn: (values: BannerFormValues) => createBanner(toBannerPayload(values)),
    onSuccess: (banner) => {
      notifySuccess(`Banner "${bannerTitle(banner)}" created`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to create banner"),
  });
}

export function useUpdateBanner() {
  const invalidate = useInvalidateBanners();
  return useMutation({
    mutationFn: ({ id, values }: { id: string; values: BannerFormValues }) => updateBanner(id, toBannerPayload(values)),
    onSuccess: (banner) => {
      notifySuccess(`Banner "${bannerTitle(banner)}" updated`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to update banner"),
  });
}

/** Show or hide a banner straight from the list. */
export function useToggleBanner() {
  const invalidate = useInvalidateBanners();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateBanner(id, { isActive } satisfies BannerInput),
    onSuccess: (banner) => {
      notifySuccess(banner.isActive ? `"${bannerTitle(banner)}" is visible again` : `"${bannerTitle(banner)}" is hidden`);
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to update banner"),
  });
}

/** Moves slides at once and rolls back if the server refuses the new order. */
export function useReorderBanners() {
  const queryClient = useQueryClient();
  const key = adminKeys.banners.list();
  return useMutation({
    mutationFn: (ordered: BannerItem[]) => reorderBanners(ordered.map((banner) => banner.id)),
    onMutate: async (ordered) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<BannerItem[]>(key);
      queryClient.setQueryData(key, ordered);
      return { previous };
    },
    onSuccess: (banners) => queryClient.setQueryData(key, banners),
    onError: (error, _ordered, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      notifyError(error, "Failed to save the new order");
    },
  });
}

export function useDeleteBanner() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateBanners();
  return useMutation({
    mutationFn: (id: string) => deleteBanner(id),
    onSuccess: (_data, id) => {
      notifySuccess("Banner deleted");
      queryClient.removeQueries({ queryKey: adminKeys.banners.detail(id) });
      invalidate();
    },
    onError: (error) => notifyError(error, "Failed to delete banner"),
  });
}

"use client";

import { useQuery } from "@tanstack/react-query";
import { getBannerById, getBanners } from "@/services/api/banners.api";
import { adminKeys } from "@/lib/query-keys";
import type { BannerItem } from "@/types/admin";

export function useBanners() {
  return useQuery<BannerItem[]>({
    queryKey: adminKeys.banners.list(),
    queryFn: getBanners,
  });
}

export function useBannerDetail(id: string | null) {
  return useQuery<BannerItem>({
    queryKey: adminKeys.banners.detail(id),
    queryFn: () => getBannerById(id as string),
    enabled: Boolean(id),
  });
}

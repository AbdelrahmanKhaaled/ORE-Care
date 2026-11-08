import { del, get, patch, post, put } from "./client";
import type { BannerHighlight, BannerItem } from "@/types/admin";

/** Every field is optional; `null` clears it on edit. */
export interface BannerInput {
  subheading?: string | null;
  heading?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  highlights?: BannerHighlight[] | null;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  secondaryCtaLabel?: string | null;
  secondaryCtaUrl?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  isActive?: boolean;
}

/** Home slider banners in slide order. */
export async function getBanners(): Promise<BannerItem[]> {
  return get<BannerItem[]>("/admin/banners", { placement: "HOME_CAROUSEL" });
}

export async function getBannerById(id: string): Promise<BannerItem> {
  return get<BannerItem>(`/admin/banners/${id}`);
}

export async function createBanner(input: BannerInput): Promise<BannerItem> {
  return post<BannerItem>("/admin/banners", input);
}

export async function updateBanner(id: string, input: BannerInput): Promise<BannerItem> {
  return patch<BannerItem>(`/admin/banners/${id}`, input);
}

export async function reorderBanners(ids: string[]): Promise<BannerItem[]> {
  return put<BannerItem[]>("/admin/banners/order", { ids });
}

export async function deleteBanner(id: string): Promise<null> {
  return del<null>(`/admin/banners/${id}`);
}

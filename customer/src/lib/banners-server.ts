import { publicEnv } from "@/lib/env";
import type { HomeBanner } from "@/types/banner";

/** Dashboard edits reach the home page within this many seconds. */
export const BANNERS_REVALIDATE_SECONDS = 60;
const BANNERS_TIMEOUT_MS = 3_000;

/** Live home slider banners, rendered on the server so the hero never flashes a loading state. Never throws. */
export async function fetchHomeBanners(): Promise<HomeBanner[]> {
  try {
    const response = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}/banners?placement=HOME_CAROUSEL`, {
      headers: { Accept: "application/json" },
      next: { revalidate: BANNERS_REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(BANNERS_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("data" in body)) return [];
    const { data } = body as { data: unknown };
    return Array.isArray(data) ? (data as HomeBanner[]) : [];
  } catch {
    return [];
  }
}

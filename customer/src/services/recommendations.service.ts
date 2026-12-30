import { api, unwrap } from "@/services/api";
import type { Features, RecommendationEvent, RecommendationSections, SectionKey } from "@/types/recommendations";

const BASE = "/recommendations";
const get = async <T>(path: string, params?: object) => unwrap<T>((await api.get(path, { params })).data);

export const getFeatures = () => get<Features>("/features");
export const getHomeSections = (limit?: number) => get<RecommendationSections>(`${BASE}/home`, { limit });
export const getProductSections = (productId: string, limit?: number) => get<RecommendationSections>(`${BASE}/products/${encodeURIComponent(productId)}`, { limit });
export const getSection = (section: SectionKey) => get<RecommendationSections>(`${BASE}/sections/${section}`);

export async function sendEvents(events: RecommendationEvent[]): Promise<void> {
  await api.post(`${BASE}/events`, { events });
}
export async function setNotInterested(productId: string, hidden: boolean): Promise<void> {
  const path = `${BASE}/feedback/${encodeURIComponent(productId)}`;
  await (hidden ? api.put(path) : api.delete(path));
}
/** Deletes what the customer looked at and what they were not interested in. */
export async function clearHistory(): Promise<void> {
  await api.delete(`${BASE}/history`);
}

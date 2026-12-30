import type { RecommendationConfig, RecommendationPreview, RecommendationPreviewInput, RecommendationSettings, RecommendationStatus } from "@/types/recommendations";
import { get, post, put } from "./client";

const BASE = "/admin/recommendations";

export const getRecommendationSettings = () => get<RecommendationSettings>(`${BASE}/settings`);
export const saveRecommendationSettings = (expectedVersion: number, config: RecommendationConfig) => put<RecommendationSettings>(`${BASE}/settings`, { expectedVersion, config });
export const getRecommendationStatus = () => get<RecommendationStatus>(`${BASE}/status`);
export const refreshRecommendations = () => post<{ message: string }>(`${BASE}/refresh`, {});
/** Stores nothing. `config` tries unsaved changes. */
export const previewRecommendations = (input: RecommendationPreviewInput) => post<RecommendationPreview>(`${BASE}/preview`, input);

import { api, unwrap } from "@/services/api";
import type { RecommendationsPage, SkinAnalysis, SkinAnalysisPage } from "@/types/skin-analysis";

/** `GET /skin-analysis`: newest first. */
export async function listSkinAnalyses(limit: number): Promise<SkinAnalysisPage> {
  const response = await api.get("/skin-analysis", { params: { page: 1, limit } });
  return unwrap<SkinAnalysisPage>(response.data);
}

/** `GET /skin-analysis/:id` */
export async function getSkinAnalysis(id: string): Promise<SkinAnalysis> {
  const response = await api.get(`/skin-analysis/${encodeURIComponent(id)}`);
  return unwrap<SkinAnalysis>(response.data);
}

/** `POST /skin-analysis` without an image: the backend analyses the saved skin profile and answers once it's done. */
export async function startSkinAnalysis(): Promise<SkinAnalysis> {
  const response = await api.post("/skin-analysis", {});
  return unwrap<SkinAnalysis>(response.data);
}

/** `GET /recommendations`: products ranked from the skin profile and latest completed analysis. */
export async function getRecommendations(limit: number): Promise<RecommendationsPage> {
  const response = await api.get("/recommendations", { params: { page: 1, limit } });
  return unwrap<RecommendationsPage>(response.data);
}

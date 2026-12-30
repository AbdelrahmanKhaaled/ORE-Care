import type { DateRange, IntelligenceHealth, IntelligenceJob, IntelligenceOverview, JobStatus, OwnJobType, QuestionnaireAnalytics, RecommendationAnalytics, RecommendedProducts, RoutineAnalytics } from "@/types/skin-intelligence";
import type { PaginatedResult } from "@/types/admin";
import type { Section } from "@/types/recommendations";
import { get, post } from "./client";

const BASE = "/admin/skin-intelligence";
const params = (query: object) => query as Record<string, unknown>;

export const getIntelligenceOverview = () => get<IntelligenceOverview>(`${BASE}/overview`);
export const getRecommendationAnalytics = (range: DateRange) => get<RecommendationAnalytics>(`${BASE}/analytics/recommendations`, params(range));
export interface RecommendedProductsQuery extends DateRange { section?: Section; sort: "impressions" | "clicks" | "cartAdds" | "purchases"; page: number; limit: number }
export const getRecommendedProducts = (query: RecommendedProductsQuery) => get<RecommendedProducts>(`${BASE}/analytics/recommendations/products`, params(query));
export const getRoutineAnalytics = (range: DateRange) => get<RoutineAnalytics>(`${BASE}/analytics/routines`, params(range));
export const getQuestionnaireAnalytics = (range: DateRange) => get<QuestionnaireAnalytics>(`${BASE}/analytics/questionnaire`, params(range));

export const getIntelligenceHealth = () => get<IntelligenceHealth>(`${BASE}/health`);
export interface JobQuery { type?: OwnJobType; status?: JobStatus; page: number; limit: number }
export const getIntelligenceJobs = (query: JobQuery) => get<PaginatedResult<IntelligenceJob>>(`${BASE}/jobs`, params(query));
export const retryIntelligenceJob = (id: string) => post<{ message: string }>(`${BASE}/jobs/${id}/retry`, {});

export type ReportName = "catalogue" | "recommendations" | "recommended-products" | "routines";
/** The file as text. Errors arrive as usual, because the server never sends half a file. */
export const getReport = (name: ReportName, query: object) => get<string>(`${BASE}/exports/${name}.csv`, params(query));

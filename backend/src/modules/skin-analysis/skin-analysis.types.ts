import type { AiMetricType, AiSessionStatus } from '../../generated/prisma/enums.js';

// -----------------------------------------------------------------------------
// Analyzer contract (implemented by the mock today, a real provider later)
// -----------------------------------------------------------------------------

export interface AnalysisLabel {
  id: string;
  code: string;
  name: string;
}

/** The skin questionnaire answers the analysis is based on. */
export interface AnalyzerQuestionnaire {
  skinTypeId: string;
  ageRange: string;
  productPreference: string;
  concernIds: string[];
  goalIds: string[];
}

export interface SkinAnalyzerInput {
  /** Null when the analysis runs on the questionnaire alone. */
  imageUrl: string | null;
  questionnaire: AnalyzerQuestionnaire;
  /** Active skin types the analyzer may choose from. */
  skinTypes: AnalysisLabel[];
  /** Active skin concerns the analyzer may choose from. */
  concerns: AnalysisLabel[];
}

export interface AnalysisMetricScore {
  metric: AiMetricType;
  /** 0–100 */
  score: number;
}

export interface SkinAnalyzerOutput {
  skinType: AnalysisLabel;
  concerns: AnalysisLabel[];
  /** 0–1 */
  confidenceScore: number;
  metrics: AnalysisMetricScore[];
  headlineGoal: string;
  summary: string;
}

export interface SkinAnalyzer {
  readonly provider: string;
  readonly modelVersion: string;
  analyze(input: SkinAnalyzerInput): Promise<SkinAnalyzerOutput>;
}

// -----------------------------------------------------------------------------
// Stored JSON (`AiAnalysisSession.rawOutput`)
// -----------------------------------------------------------------------------

export interface StoredAnalysisResult {
  skinType: AnalysisLabel;
  concerns: AnalysisLabel[];
  confidenceScore: number;
}

export interface StoredAnalysisOutput {
  imageUrl: string | null;
  result?: StoredAnalysisResult;
}

// -----------------------------------------------------------------------------
// API responses
// -----------------------------------------------------------------------------

export interface AnalysisSummaryResponse {
  id: string;
  imageUrl: string | null;
  status: AiSessionStatus;
  createdAt: Date;
}

export interface PaginatedAnalysesResponse {
  items: AnalysisSummaryResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AnalysisResultResponse {
  skinType: AnalysisLabel;
  concerns: AnalysisLabel[];
  confidenceScore: number;
  metrics: AnalysisMetricScore[];
  headlineGoal: string | null;
  summary: string | null;
  /** Placeholder: product recommendations are produced by a separate module. */
  recommendations: [];
}

export interface AnalysisDetailsResponse extends AnalysisSummaryResponse {
  startedAt: Date | null;
  completedAt: Date | null;
  result: AnalysisResultResponse | null;
}

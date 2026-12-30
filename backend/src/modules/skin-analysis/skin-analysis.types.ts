import type { AiSessionStatus } from '../../generated/prisma/enums.js';
import type { AssessmentResult } from './skin-assessment.js';

export interface AnalysisLabel {
  id: string;
  code: string;
  name: string;
}

export interface AnalysisSummaryResponse {
  id: string;
  /** Echoed for older clients. The image is never fetched, inspected or used. */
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

export interface AnalysisDetailsResponse extends AnalysisSummaryResponse {
  startedAt: Date | null;
  completedAt: Date | null;
  result: AssessmentResult | null;
}

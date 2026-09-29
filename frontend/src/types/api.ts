/** Mirrors the backend response envelope (backend/src/common/types/api.types.ts). */
export interface ApiSuccessResponse<TData> {
  success: true;
  data: TData;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorBody;
}

export type ApiResponse<TData> = ApiSuccessResponse<TData> | ApiErrorResponse;

/** Mirrors backend/src/modules/health/health.types.ts. */
export interface DependencyCheck {
  status: "up" | "down";
  latencyMs: number;
  error?: string;
}

export interface HealthReport {
  status: "ok" | "degraded";
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  checks?: {
    database: DependencyCheck;
  };
}

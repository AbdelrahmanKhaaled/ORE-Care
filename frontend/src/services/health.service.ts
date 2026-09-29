import { apiRequest } from "@/services/api-client";
import type { HealthReport } from "@/types/api";

export const healthService = {
  getHealth(options: { includeChecks?: boolean; signal?: AbortSignal } = {}): Promise<HealthReport> {
    return apiRequest<HealthReport>("/health", {
      query: { checks: options.includeChecks ? "true" : undefined },
      signal: options.signal,
      cache: "no-store",
    });
  },
};

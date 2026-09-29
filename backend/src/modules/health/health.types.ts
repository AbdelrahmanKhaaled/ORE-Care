import type { PrismaClient } from '@/database/prisma.js';

export type OverallStatus = 'ok' | 'degraded';
export type DependencyStatus = 'up' | 'down';

export interface DependencyCheck {
  status: DependencyStatus;
  latencyMs: number;
  error?: string;
}

export interface HealthChecks {
  database: DependencyCheck;
}

export interface HealthReport {
  status: OverallStatus;
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  checks?: HealthChecks;
}

/** Only the Prisma capability the health repository needs — keeps the module easy to stub in tests. */
export type HealthDatabaseClient = Pick<PrismaClient, '$queryRaw'>;

export interface HealthRepositoryContract {
  pingDatabase(): Promise<void>;
}

export interface HealthServiceOptions {
  serviceName: string;
  version: string;
  environment: string;
}

export interface HealthModuleDependencies {
  database: HealthDatabaseClient;
  options: HealthServiceOptions;
}

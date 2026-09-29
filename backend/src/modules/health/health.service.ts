import { AppError } from '@/common/errors/app-error.js';

import type {
  DependencyCheck,
  HealthReport,
  HealthRepositoryContract,
  HealthServiceOptions,
} from './health.types.js';

export class HealthService {
  constructor(
    private readonly repository: HealthRepositoryContract,
    private readonly options: HealthServiceOptions,
    private readonly now: () => number = Date.now,
  ) {}

  /** Liveness: the process is up. Dependency checks run only when requested. */
  async getHealth(includeChecks: boolean): Promise<HealthReport> {
    if (!includeChecks) return this.buildReport();

    const database = await this.checkDatabase();
    return this.buildReport({ database });
  }

  /** Readiness: the API can serve traffic only when its dependencies are reachable. */
  async getReadiness(): Promise<HealthReport> {
    const database = await this.checkDatabase();
    const report = this.buildReport({ database });

    if (report.status !== 'ok') {
      throw AppError.serviceUnavailable('Service is not ready', report);
    }

    return report;
  }

  private async checkDatabase(): Promise<DependencyCheck> {
    const startedAt = this.now();
    try {
      await this.repository.pingDatabase();
      return { status: 'up', latencyMs: this.now() - startedAt };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: this.now() - startedAt,
        error: this.describeError(error),
      };
    }
  }

  /** Never leak driver internals in production; elsewhere keep the most informative line. */
  private describeError(error: unknown): string {
    if (this.options.environment === 'production' || !(error instanceof Error)) {
      return 'Database is unreachable';
    }
    const lines = error.message.split('\n').map((line) => line.trim()).filter(Boolean);
    return lines.find((line) => line.includes('Message:')) ?? lines.at(-1) ?? 'Database is unreachable';
  }

  private buildReport(checks?: HealthReport['checks']): HealthReport {
    const allUp = !checks || Object.values(checks).every((check) => check.status === 'up');

    return {
      status: allUp ? 'ok' : 'degraded',
      service: this.options.serviceName,
      version: this.options.version,
      environment: this.options.environment,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date(this.now()).toISOString(),
      ...(checks && { checks }),
    };
  }
}

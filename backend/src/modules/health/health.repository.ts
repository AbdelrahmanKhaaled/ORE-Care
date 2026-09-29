import type { HealthDatabaseClient, HealthRepositoryContract } from './health.types.js';

export class HealthRepository implements HealthRepositoryContract {
  constructor(private readonly database: HealthDatabaseClient) {}

  async pingDatabase(): Promise<void> {
    await this.database.$queryRaw`SELECT 1`;
  }
}

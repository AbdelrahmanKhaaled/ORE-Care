import { describe, expect, it, vi } from 'vitest';

import { AppError } from '@/common/errors/app-error.js';
import { HealthService } from '@/modules/health/health.service.js';
import type { HealthRepositoryContract } from '@/modules/health/health.types.js';

const options = { serviceName: 'ore-care-backend', version: '0.1.0', environment: 'test' };

function createService(pingDatabase: HealthRepositoryContract['pingDatabase']) {
  return new HealthService({ pingDatabase }, options, () => 1_700_000_000_000);
}

describe('HealthService', () => {
  it('returns liveness without touching the database by default', async () => {
    const ping = vi.fn(() => Promise.resolve());
    const report = await createService(ping).getHealth(false);

    expect(report).toMatchObject({ status: 'ok', service: 'ore-care-backend', version: '0.1.0' });
    expect(report.checks).toBeUndefined();
    expect(ping).not.toHaveBeenCalled();
  });

  it('includes a database check when requested', async () => {
    const report = await createService(() => Promise.resolve()).getHealth(true);

    expect(report.status).toBe('ok');
    expect(report.checks?.database.status).toBe('up');
  });

  it('reports degraded status when the database is unreachable', async () => {
    const report = await createService(() => Promise.reject(new Error('db down'))).getHealth(true);

    expect(report.status).toBe('degraded');
    expect(report.checks?.database).toMatchObject({ status: 'down', error: 'db down' });
  });

  it('throws a 503 AppError from readiness when the database is down', async () => {
    const service = createService(() => Promise.reject(new Error('db down')));

    await expect(service.getReadiness()).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.statusCode === 503,
    );
  });
});

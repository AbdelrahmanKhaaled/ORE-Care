import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createTestApp } from '../helpers/create-test-app.js';

describe('Core Health Endpoint (GET /api/health)', () => {
  it('returns 200 with status ok and database connected when DB is reachable', async () => {
    const { app } = createTestApp({ databaseUp: true });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'Health check passed',
      data: {
        status: 'ok',
        database: 'connected',
      },
    });
  });

  it('returns 503 when the database is unreachable', async () => {
    const { app } = createTestApp({ databaseUp: false });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.body.success).toBe(false);
    expect(response.body.code).toBe('SERVICE_UNAVAILABLE');
    expect(response.body.error.details).toEqual({
      status: 'degraded',
      database: 'disconnected',
    });
  });
});

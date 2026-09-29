import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createTestApp } from '../../helpers/create-test-app.js';

describe('Health routes', () => {
  it('GET /api/v1/health returns 200 with the success envelope', async () => {
    const { app, $queryRaw } = createTestApp();

    const response = await request(app).get('/api/v1/health').expect(200);

    expect(response.body).toMatchObject({
      success: true,
      data: { status: 'ok', service: 'ore-care-backend', environment: 'test' },
    });
    expect($queryRaw).not.toHaveBeenCalled();
  });

  it('GET /api/v1/health?checks=true includes the database check', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/v1/health?checks=true').expect(200);

    expect(response.body.data.checks.database.status).toBe('up');
  });

  it('rejects invalid query parameters with 422', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/v1/health?checks=maybe').expect(422);

    expect(response.body).toMatchObject({ success: false, error: { code: 'VALIDATION_ERROR' } });
    expect(response.body.error.details[0]).toMatchObject({ location: 'query', path: 'checks' });
  });

  it('GET /api/v1/health/ready returns 200 when the database is up', async () => {
    const { app } = createTestApp({ databaseUp: true });

    await request(app).get('/api/v1/health/ready').expect(200);
  });

  it('GET /api/v1/health/ready returns 503 when the database is down', async () => {
    const { app } = createTestApp({ databaseUp: false });

    const response = await request(app).get('/api/v1/health/ready').expect(503);

    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(response.body.error.details.checks.database.status).toBe('down');
  });
});

describe('App fallbacks and docs', () => {
  it('returns a 404 envelope for unknown routes', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/v1/does-not-exist').expect(404);

    expect(response.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
  });

  it('returns 400 for malformed JSON bodies', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken":')
      .expect(400);

    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('serves the OpenAPI document including the health paths', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/docs.json').expect(200);

    expect(response.body.openapi).toBe('3.0.3');
    expect(Object.keys(response.body.paths)).toEqual(expect.arrayContaining(['/health', '/health/ready']));
  });
});

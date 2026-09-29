import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AppError } from '@/common/errors/AppError.js';
import { createErrorHandler } from '@/common/errors/errorHandler.js';
import { notFoundMiddleware } from '@/common/middlewares/notFound.middleware.js';

describe('Centralized Error Handler', () => {
  it('formats AppError with correct status code, message, and error code', async () => {
    const app = express();
    app.get('/test-error', (_req, _res, next) => {
      next(AppError.conflict('Resource already exists', { field: 'email' }));
    });
    app.use(createErrorHandler({ exposeInternalErrors: true }));

    const res = await request(app).get('/test-error');

    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      success: false,
      message: 'Resource already exists',
      code: 'CONFLICT',
      error: {
        code: 'CONFLICT',
        message: 'Resource already exists',
        details: { field: 'email' },
      },
    });
  });

  it('translates ZodError into 422 VALIDATION_ERROR with issues list', async () => {
    const app = express();
    app.use(express.json());
    app.post('/test-zod', (req, _res, next) => {
      const schema = z.object({ age: z.number().min(18, 'Age must be at least 18') });
      const result = schema.safeParse(req.body);
      if (!result.success) {
        return next(result.error);
      }
      _res.json({ ok: true });
    });
    app.use(createErrorHandler({ exposeInternalErrors: true }));

    const res = await request(app).post('/test-zod').send({ age: 10 });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors[0]).toEqual({
      path: 'age',
      message: 'Age must be at least 18',
    });
  });

  it('translates malformed JSON syntax into 400 BAD_REQUEST', async () => {
    const app = express();
    app.use(express.json());
    app.post('/test-json', (_req, res) => res.json({ ok: true }));
    app.use(createErrorHandler({ exposeInternalErrors: true }));

    const res = await request(app)
      .post('/test-json')
      .set('Content-Type', 'application/json')
      .send('{"bad json":');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('BAD_REQUEST');
  });

  it('formats unhandled internal errors as 500 INTERNAL_ERROR', async () => {
    const app = express();
    app.get('/crash', () => {
      throw new Error('Database disk corrupted');
    });
    app.use(createErrorHandler({ exposeInternalErrors: false }));

    const res = await request(app).get('/crash');

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('INTERNAL_ERROR');
    expect(res.body.message).toBe('An unexpected error occurred');
  });

  it('handles unknown routes with 404 NOT_FOUND via notFoundMiddleware', async () => {
    const app = express();
    app.use(notFoundMiddleware);
    app.use(createErrorHandler({ exposeInternalErrors: true }));

    const res = await request(app).get('/non-existent-route');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(res.body.message).toContain('/non-existent-route');
  });
});

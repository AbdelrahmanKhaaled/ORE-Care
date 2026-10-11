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

  it('hides internal details and stack traces in production but keeps them in development', async () => {
    const build = (exposeInternalErrors: boolean) => {
      const app = express();
      app.get('/crash', (_req, _res, next) => {
        next(AppError.internal('Invalid notification payload', [{ path: 'userId', secret: 'jwt-signing-key' }]));
      });
      app.use(createErrorHandler({ exposeInternalErrors }));
      return app;
    };

    const production = await request(build(false)).get('/crash');
    const development = await request(build(true)).get('/crash');

    expect(production.status).toBe(500);
    expect(production.body).toEqual({
      success: false,
      message: 'An unexpected error occurred',
      code: 'INTERNAL_ERROR',
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
    expect(production.text).not.toMatch(/jwt-signing-key|at .+\.ts:\d+/);
    expect(development.body.message).toBe('Invalid notification payload');
    expect(development.body.error.details).toHaveLength(1);
  });

  it('turns unique-constraint violations into 409 without leaking driver SQL or values', async () => {
    const duplicate = (target: unknown) =>
      Object.assign(new Error('Unique constraint failed'), {
        code: 'P2002',
        meta: {
          modelName: 'User',
          target,
          driverAdapterError: {
            cause: { originalMessage: "Duplicate entry 'layla@example.com' for key 'users_email_key'", kind: 'UniqueConstraintViolation' },
          },
        },
      });
    const app = express();
    app.get('/array', (_req, _res, next) => next(duplicate(['email'])));
    app.get('/string', (_req, _res, next) => next(duplicate('users_email_key')));
    app.get('/none', (_req, _res, next) => next(duplicate(undefined)));
    app.use(createErrorHandler({ exposeInternalErrors: false }));

    const byFields = await request(app).get('/array');
    const byIndex = await request(app).get('/string');
    const unknown = await request(app).get('/none');

    expect(byFields.status).toBe(409);
    expect(byFields.body.message).toBe('A record with this email already exists');
    expect(byFields.body.error.details).toEqual({ fields: ['email'] });
    expect(byIndex.status).toBe(409);
    expect(byIndex.body.error.details).toEqual({ fields: ['users_email_key'] });
    expect(unknown.status).toBe(409);
    expect(unknown.body.message).toBe('A record with this value already exists');
    expect(unknown.body.error.details).toBeUndefined();
    for (const res of [byFields, byIndex, unknown]) {
      expect(res.text).not.toMatch(/Duplicate entry|layla@example\.com|driverAdapterError|modelName/);
    }
  });

  it('answers other client body errors with 4xx instead of 500', async () => {
    const app = express();
    app.use(express.json());
    app.post('/test-json', (_req, res) => res.json({ ok: true }));
    app.use(createErrorHandler({ exposeInternalErrors: false }));

    const res = await request(app)
      .post('/test-json')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'x-unknown')
      .send('{"a":1}');

    expect(res.status).toBe(415);
    expect(res.body.code).toBe('BAD_REQUEST');
    expect(res.body.message).toBe('Invalid request body');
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

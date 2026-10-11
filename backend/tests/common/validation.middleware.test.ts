import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createErrorHandler } from '@/common/errors/errorHandler.js';
import { getValidated, validate } from '@/common/middlewares/validation.middleware.js';

describe('Validation Middleware', () => {
  it('validates and parses valid body and query parameters', async () => {
    const app = express();
    app.use(express.json());

    const bodySchema = z.object({
      name: z.string().min(2),
      email: z.string().email(),
    });

    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).default(10),
    });

    app.post(
      '/users',
      validate({ body: bodySchema, query: querySchema }),
      (req, res) => {
        const body = getValidated<{ name: string; email: string }>(req, 'body');
        const query = getValidated<{ limit: number }>(req, 'query');
        res.json({ body, query });
      },
    );

    app.use(createErrorHandler());

    const res = await request(app)
      .post('/users?limit=25')
      .send({ name: 'Sara', email: 'sara@example.com' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      body: { name: 'Sara', email: 'sara@example.com' },
      query: { limit: 25 },
    });
  });

  it('rejects invalid fields and returns 422 with validation errors', async () => {
    const app = express();
    app.use(express.json());

    const bodySchema = z.object({
      password: z.string().min(8, 'Password must be at least 8 characters'),
    });

    app.post('/register', validate({ body: bodySchema }), (_req, res) => {
      res.json({ ok: true });
    });

    app.use(createErrorHandler());

    const res = await request(app).post('/register').send({ password: 'short' });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.errors).toEqual([
      {
        location: 'body',
        path: 'password',
        message: 'Password must be at least 8 characters',
      },
    ]);
  });

  it('throws an internal error when getValidated is called on an unvalidated part', () => {
    const fakeReq = {} as Parameters<typeof getValidated>[0];
    expect(() => getValidated(fakeReq, 'body')).toThrow('Request body was not validated');
  });
});

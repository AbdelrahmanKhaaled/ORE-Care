import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { errorHandler } from '@/common/errors/errorHandler.js';
import { createRoutineController } from '@/modules/skin-routine/routine.controller.js';
import { createRoutineRoutes } from '@/modules/skin-routine/routine.routes.js';
import type { RoutineService } from '@/modules/skin-routine/routine.service.js';

const ID = '0191d2a0-0000-7000-8000-000000000001';
const STEP = '0191d2a0-0000-7000-8000-000000000002';

/** What the API accepts and how it answers. What the service does is covered by tests/mysql/skin-routine.qa.ts. */
describe('routine routes', () => {
  const service = {
    generate: vi.fn(), getCurrent: vi.fn(), getRoutine: vi.fn(), list: vi.fn(), getAlternatives: vi.fn(), replaceStep: vi.fn(), updateSchedule: vi.fn(), activate: vi.fn(), archive: vi.fn(), delete: vi.fn(), addToCart: vi.fn(),
  };
  const app = express();
  app.use(express.json());
  app.use('/routines', createRoutineRoutes(createRoutineController(service as unknown as RoutineService), (req, _res, next) => {
    if (req.get('x-user')) req.user = { id: req.get('x-user')! } as never;
    next();
  }, true));
  app.use(errorHandler);
  const as = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string) => request(app)[method](`/routines${path}`).set('x-user', 'u1');

  beforeEach(() => { for (const fn of Object.values(service)) fn.mockReset().mockResolvedValue({}); });

  it('answers 201 only when a routine was created, and reports a repeated request', async () => {
    service.generate.mockResolvedValueOnce({ result: { outcome: 'COMPLETE', routine: {} }, created: true, replayed: false });
    expect((await as('post', '').send({})).status).toBe(201);
    service.generate.mockResolvedValueOnce({ result: { outcome: 'BLOCKED', routine: null }, created: false, replayed: false });
    expect(await as('post', '').send({})).toMatchObject({ status: 200, body: { data: { outcome: 'BLOCKED' } } });
    service.generate.mockResolvedValueOnce({ result: { outcome: 'COMPLETE', routine: {} }, created: false, replayed: true });
    const replay = await as('post', '').set('Idempotency-Key', ID).send({});
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotency-replayed']).toBe('true');
    expect(service.generate).toHaveBeenLastCalledWith('u1', { useOwnedProducts: true }, ID);
  });

  it('always uses the signed-in customer', async () => {
    await as('get', '/current');
    expect(service.getCurrent).toHaveBeenCalledWith('u1');
    expect((await request(app).get('/routines/current')).status).toBe(401);
    expect((await as('post', '').send({ userId: 'someone' })).status).toBe(422);
  });

  it.each<[Parameters<typeof as>[0], string, object]>([
    ['get', '/not-an-id', {}],
    ['patch', `/${ID}/steps/${STEP}`, { productId: ID }],
    ['patch', `/${ID}/steps/${STEP}`, { productId: ID, expectedVersion: 1, applyTo: 'ALL' }],
    ['post', `/${ID}/activate`, {}],
    ['post', `/${ID}/cart`, { stepIds: [] }],
    ['put', `/${ID}/schedule`, { expectedVersion: 1, morningTime: '7am', eveningTime: null, timezone: null, remindersEnabled: false }],
  ])('refuses %s %s %j', async (method, path, body) => {
    expect((await as(method, path).send(body)).status).toBe(422);
  });
});

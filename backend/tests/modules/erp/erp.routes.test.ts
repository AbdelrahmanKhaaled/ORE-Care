import express, { type RequestHandler } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { AppError } from '@/common/errors/AppError.js';
import { errorHandler } from '@/common/errors/errorHandler.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { createErpModule } from '@/modules/erp/erp.module.js';
import type { PermissionGuard } from '@/common/middlewares/permission.middleware.js';

import { createFakeErpPrisma } from '../../helpers/fake-erp-prisma.js';

const T = '2026-11-08T10:00:00.000Z';
const empty = { items: [], invalid: [], seenIds: new Set<string>(), firstServerTime: T, total: 0 };

function build(role: 'SUPER_ADMIN' | 'ADMIN' | 'CUSTOMER', allowed: string[] = []) {
  const db = createFakeErpPrisma();
  const source: InbucoCatalogSource = {
    store: vi.fn(async () => ({ id: 's', name: 'Shop', currency: 'SAR', pricesIncludeVat: true })),
    branches: vi.fn(async () => ({ items: [], invalid: [], seenIds: new Set<string>() })),
    categories: vi.fn(async () => empty),
    products: vi.fn(async () => empty),
    stock: vi.fn(async () => empty),
  };
  const auth: RequestHandler = (req, _res, next) => {
    req.user = { id: 'admin-1', role } as never;
    next();
  };
  const permit: PermissionGuard = (code) => (req, _res, next) => {
    const codes = typeof code === 'string' ? [code] : code;
    if (req.user?.role === 'SUPER_ADMIN' || (req.user?.role === 'ADMIN' && codes.some((c) => allowed.includes(c)))) return next();
    next(AppError.forbidden());
  };
  const { router } = createErpModule({ database: db.prisma, permit, authMiddleware: auth, source });
  const app = express();
  app.use(express.json());
  app.use('/admin/erp', router);
  app.use(errorHandler);
  return { app, db, source };
}

describe('admin ERP sync API', () => {
  it('rejects customers and admins without the permission', async () => {
    expect((await request(build('CUSTOMER').app).post('/admin/erp/sync/full')).status).toBe(403);
    expect((await request(build('ADMIN', ['ERP_VIEW']).app).post('/admin/erp/sync/full')).status).toBe(403);
    expect((await request(build('ADMIN', []).app).get('/admin/erp/status')).status).toBe(403);
  });

  it('lets a view-only admin read status and runs', async () => {
    const { app } = build('ADMIN', ['ERP_VIEW']);
    const status = await request(app).get('/admin/erp/status');
    expect(status.status).toBe(200);
    expect(status.body.data).toMatchObject({ isRunning: false, lastSuccessfulRun: null, checkpoint: null });
    expect((await request(app).get('/admin/erp/runs')).body.data).toEqual([]);
  });

  it('starts a full synchronisation in the background (202) and exposes its result', async () => {
    const { app, db } = build('ADMIN', ['ERP_SYNC', 'ERP_VIEW']);
    const started = await request(app).post('/admin/erp/sync/full');
    expect(started.status).toBe(202);
    expect(started.body.data).toMatchObject({ status: 'RUNNING', runId: expect.any(String) });
    await vi.waitFor(() => expect(db.tables['erpSyncRun']![0]!).toMatchObject({ status: 'SUCCESS', type: 'FULL', triggeredBy: 'admin-1' }));
    const status = await request(app).get('/admin/erp/status');
    expect(status.body.data.lastSuccessfulRun).toMatchObject({ type: 'FULL', status: 'SUCCESS' });
  });

  it('lists recorded INBUCO notifications for ERP_VIEW, newest first, optionally by status', async () => {
    const { app, db } = build('ADMIN', ['ERP_VIEW']);
    db.seed('erpWebhookEvent', { id: 'e1', eventType: 'product.updated', bodyHash: 'a', status: 'PROCESSED', receivedAt: new Date('2026-12-01T10:00:00Z') });
    db.seed('erpWebhookEvent', { id: 'e2', eventType: 'order.confirmed', bodyHash: 'b', status: 'FAILED', receivedAt: new Date('2026-12-01T11:00:00Z') });
    expect((await request(app).get('/admin/erp/notifications')).body.data.map((e: { id: string }) => e.id)).toEqual(['e2', 'e1']);
    const failed = await request(app).get('/admin/erp/notifications?status=FAILED');
    expect(failed.body.data.map((e: { id: string }) => e.id)).toEqual(['e2']);
    expect((await request(build('ADMIN', []).app).get('/admin/erp/notifications')).status).toBe(403);
  });

  it('records a failed run when incremental sync is requested before the initial import', async () => {
    const { app, db } = build('SUPER_ADMIN');
    expect((await request(app).post('/admin/erp/sync/incremental')).status).toBe(202);
    await vi.waitFor(() => expect(db.tables['erpSyncRun']![0]!).toMatchObject({ status: 'FAILED', error: expect.stringContaining('full synchronisation') }));
    expect((await request(app).get('/admin/erp/status')).body.data.lastFailedRun).toMatchObject({ type: 'INCREMENTAL' });
  });
});

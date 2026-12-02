import { Router, type Request, type RequestHandler, type Response } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { PrismaClient } from '../../database/prisma.js';
import { logger } from '../../common/utils/logger.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { InbucoCatalogClient } from './inbuco.client.js';
import type { InbucoCatalogSource } from './inbuco.client.js';
import { ErpSyncService, type SyncRunHandle } from './inbuco.sync.js';

export interface ErpModuleDependencies {
  database: PrismaClient;
  permit: PermissionGuard;
  authMiddleware?: RequestHandler;
  /** Defaults to the INBUCO client configured from INBUCO_BASE_URL / INBUCO_STORE_API_KEY. */
  source?: InbucoCatalogSource;
}

/**
 * Admin-only ERP synchronisation API, mounted at /admin/erp. Sync actions start a background run and answer 202 with the
 * run id (a full import can take minutes); progress and results are read from /status and /runs. Recorded INBUCO
 * notifications are listed by /notifications. The daily reconciliation scheduler lives in reconciliation.scheduler.ts.
 */
export function createErpModule({ database, permit, authMiddleware, source = InbucoCatalogClient.fromEnvironment() }: ErpModuleDependencies) {
  const service = new ErpSyncService({ prisma: database, source });
  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = Router();

  const start = (begin: (userId: string | null) => Promise<SyncRunHandle>): RequestHandler =>
    async (req: Request, res: Response) => {
      const handle = await begin(req.user?.id ?? null);
      handle.done.catch((error: unknown) => logger.warn(`Background ERP synchronisation ${handle.runId} failed`, error instanceof Error ? error.message : undefined));
      sendSuccess(res, { runId: handle.runId, status: 'RUNNING' }, 'Synchronisation started', 202);
    };

  router.use(auth);
  router.get('/status', permit(PermissionCode.ERP_VIEW), async (_req, res) => {
    sendSuccess(res, await service.getStatus(), 'ERP synchronisation status retrieved successfully', 200);
  });
  router.get('/runs', permit(PermissionCode.ERP_VIEW), async (req, res) => {
    const limit = Number.parseInt(String(req.query.limit ?? '20'), 10);
    sendSuccess(res, await service.listRuns(Number.isFinite(limit) ? limit : 20), 'ERP synchronisation runs retrieved successfully', 200);
  });
  // Recorded INBUCO notifications (newest first), for diagnosing webhook deliveries. ?status=FAILED filters.
  router.get('/notifications', permit(PermissionCode.ERP_VIEW), async (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit ?? '50'), 10) || 50, 1), 200);
    const status = typeof req.query.status === 'string' && ['RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED'].includes(req.query.status)
      ? (req.query.status as 'RECEIVED' | 'PROCESSED' | 'FAILED' | 'IGNORED') : undefined;
    const items = await database.erpWebhookEvent.findMany({ ...(status && { where: { status } }), orderBy: { receivedAt: 'desc' }, take: limit });
    sendSuccess(res, items, 'INBUCO notifications retrieved successfully', 200);
  });
  router.post('/sync/full', permit(PermissionCode.ERP_SYNC), start((id) => service.startFull(id)));
  router.post('/sync/incremental', permit(PermissionCode.ERP_SYNC), start((id) => service.startIncremental(id)));
  router.post('/sync/stock', permit(PermissionCode.ERP_SYNC), start((id) => service.startStock(id)));

  return { router, service };
}

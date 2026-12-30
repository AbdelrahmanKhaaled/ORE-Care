import { createApp } from '@/app.js';
import { logger } from '@/common/utils/logger.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { disconnectPrisma, prisma } from '@/database/prisma.js';
import { InbucoCatalogClient } from '@/modules/erp/inbuco.client.js';
import { ErpSyncService } from '@/modules/erp/inbuco.sync.js';
import { parseReconciliationSchedule, ReconciliationScheduler } from '@/modules/erp/reconciliation.scheduler.js';
import type { ShipmentService } from '@/modules/integrations/shipment.service.js';
import { RealtimeGateway } from '@/modules/realtime/realtime.gateway.js';
import type { RecommendationRefreshService } from '@/modules/recommendations/refresh.service.js';
import type { OperationalCounters } from '@/modules/skin-intelligence/counters.js';
import { type JobQueue, JobWorker, jobWorkerConfigFromEnv } from '@/modules/jobs/job-queue.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function bootstrap(): void {
  const realtime = new RealtimeGateway({ prisma, corsOrigins: env.CORS_ORIGINS });
  const app = createApp({ config: env, appInfo, prisma, realtime });

  // Express 5 invokes the listen callback for bind failures too (e.g. EADDRINUSE).
  const server = app.listen(env.PORT, (error?: Error) => {
    if (error) {
      logger.error('HTTP server failed to start', error);
      process.exit(1);
    }
    logger.info(`${appInfo.name} v${appInfo.version} listening on http://localhost:${env.PORT}${env.API_PREFIX}`);
    if (env.SWAGGER_ENABLED) logger.info(`Swagger UI: http://localhost:${env.PORT}/api/docs`);
  });
  realtime.attach(server);

  // Daily INBUCO reconciliation (disabled unless ERP_RECONCILIATION_ENABLED=true).
  const erpSync = new ErpSyncService({ prisma, source: InbucoCatalogClient.fromEnvironment() });
  const reconciliation = new ReconciliationScheduler({ schedule: parseReconciliationSchedule(), run: () => erpSync.runReconciliation() });
  reconciliation.start();

  // Logestechs status polling (disabled unless LOGESTECHS_STATUS_POLL_MINUTES > 0; there is no documented webhook).
  const pollMinutes = Number(process.env.LOGESTECHS_STATUS_POLL_MINUTES);
  const shipments = app.locals.shipments as ShipmentService;
  const statusPoller = pollMinutes > 0
    ? setInterval(() => {
      shipments.syncActive().catch((error: unknown) => logger.warn('Logestechs status polling failed', error instanceof Error ? error.message : undefined));
    }, pollMinutes * 60_000)
    : null;
  statusPoller?.unref();

  // Durable background jobs (notification outbox, push retries, automatic PREPARING, shipment creation, Logestechs webhook
  // processing, 24-hour automatic completion). The timer only triggers polling; all state is in `background_jobs`, so several
  // instances may run it (claims are compare-and-swap) and a restart loses nothing. JOB_WORKER_ENABLED=false disables it.
  const workerConfig = jobWorkerConfigFromEnv();
  const jobWorker = workerConfig.enabled ? new JobWorker(app.locals.jobs as JobQueue, workerConfig.intervalMs) : null;
  jobWorker?.start();
  (app.locals.recommendationRefresh as RecommendationRefreshService).ensureScheduled()
    .catch((error: unknown) => logger.warn('The refresh of the recommendation totals could not be scheduled', error instanceof Error ? error.message : undefined));
  if (!jobWorker) logger.warn('Background job poller disabled on this instance (JOB_WORKER_ENABLED=false); immediate runs still happen unless JOBS_PAUSED=true');
  if ((app.locals.jobs as JobQueue).paused) logger.warn('JOBS_PAUSED=true: no background job will execute in this process until it is removed');

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down gracefully`);
    reconciliation.stop();
    if (statusPoller) clearInterval(statusPoller);
    jobWorker?.stop();

    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    // Closing Socket.IO disconnects its clients and also closes the HTTP server.
    realtime
      .close()
      .catch((error: unknown) => logger.error('Failed to close the HTTP server', error))
      .then(() => (app.locals.counters as OperationalCounters).flush())
      .then(() => disconnectPrisma())
      .catch((error: unknown) => logger.error('Failed to disconnect Prisma', error))
      .finally(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', reason);
  });
}

bootstrap();

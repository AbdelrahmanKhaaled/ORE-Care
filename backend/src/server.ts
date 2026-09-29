import { createApp } from '@/app.js';
import { logger } from '@/common/utils/logger.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { disconnectPrisma, prisma } from '@/database/prisma.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function bootstrap(): void {
  const app = createApp({ config: env, appInfo, prisma });

  // Express 5 invokes the listen callback for bind failures too (e.g. EADDRINUSE).
  const server = app.listen(env.PORT, (error?: Error) => {
    if (error) {
      logger.error('HTTP server failed to start', error);
      process.exit(1);
    }
    logger.info(`${appInfo.name} v${appInfo.version} listening on http://localhost:${env.PORT}${env.API_PREFIX}`);
    if (env.SWAGGER_ENABLED) logger.info(`Swagger UI: http://localhost:${env.PORT}/api/docs`);
  });

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`${signal} received, shutting down gracefully`);

    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    server.close(() => {
      disconnectPrisma()
        .catch((error: unknown) => logger.error('Failed to disconnect Prisma', error))
        .finally(() => process.exit(0));
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', reason);
  });
}

bootstrap();

import cors from 'cors';
import express, { type Express, Router } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';

import { AppError } from '@/common/errors/AppError.js';
import { createErrorHandler } from '@/common/errors/errorHandler.js';
import { notFoundMiddleware } from '@/common/middlewares/notFound.middleware.js';
import { requestLoggerMiddleware } from '@/common/middlewares/requestLogger.middleware.js';
import { sendSuccess } from '@/common/utils/response.js';
import type { AppInfo } from '@/config/app-info.js';
import { createCorsOptions } from '@/config/cors.js';
import type { Env } from '@/config/env.js';
import { createOpenApiSpec } from '@/config/swagger.js';
import type { PrismaClient } from '@/database/prisma.js';
import { createAdminModule } from '@/modules/admin/admin.module.js';
import { createAuthModule } from '@/modules/auth/auth.module.js';
import { createCartModule } from '@/modules/cart/cart.module.js';
import { createCatalogModule } from '@/modules/catalog/catalog.module.js';
import { createHealthModule } from '@/modules/health/health.module.js';
import { createInventoryModule } from '@/modules/inventory/inventory.module.js';
import { createNotificationsModule } from '@/modules/notifications/notifications.module.js';
import { createOrdersModule } from '@/modules/orders/orders.module.js';
import { createRecommendationsModule } from '@/modules/recommendations/recommendations.module.js';
import { createReviewsModule } from '@/modules/reviews/reviews.module.js';
import { createSkinAnalysisModule } from '@/modules/skin-analysis/skin-analysis.module.js';
import { createSkinProfileModule } from '@/modules/skin-profile/skin-profile.module.js';
import { createUsersModule } from '@/modules/users/users.module.js';
import { createWishlistModule } from '@/modules/wishlist/wishlist.module.js';

export interface AppDependencies {
  config: Env;
  appInfo: AppInfo;
  prisma: PrismaClient;
}

export function createApp({ config, appInfo, prisma }: AppDependencies): Express {
  const app = express();

  // Basic security and proxy configuration
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Global Core Middlewares
  app.use(helmet());
  app.use(cors(createCorsOptions(config.CORS_ORIGINS)));
  app.use(requestLoggerMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // ---- Dedicated Core Health Check Endpoint (GET /api/health) ----
  app.get('/api/health', async (_req, res, next) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      sendSuccess(
        res,
        {
          status: 'ok',
          database: 'connected',
        },
        'Health check passed',
      );
    } catch (error) {
      next(
        AppError.serviceUnavailable('Database connection failed', {
          status: 'degraded',
          database: 'disconnected',
        }),
      );
    }
  });

  // ---- Feature Modules (Modular Architecture) ----
  const healthModule = createHealthModule({
    database: prisma,
    options: { serviceName: appInfo.name, version: appInfo.version, environment: config.NODE_ENV },
  });

  const authModule = createAuthModule({
    database: prisma,
  });

  const usersModule = createUsersModule({
    database: prisma,
  });

  const catalogModule = createCatalogModule({
    database: prisma,
  });

  const inventoryModule = createInventoryModule({
    database: prisma,
  });

  const cartModule = createCartModule({
    database: prisma,
    inventoryService: inventoryModule.service,
  });

  const wishlistModule = createWishlistModule({
    database: prisma,
  });

  const ordersModule = createOrdersModule({
    database: prisma,
    inventoryService: inventoryModule.service,
  });

  const skinProfileModule = createSkinProfileModule({
    database: prisma,
  });

  const skinAnalysisModule = createSkinAnalysisModule({
    database: prisma,
  });

  const recommendationsModule = createRecommendationsModule({
    database: prisma,
  });

  const reviewsModule = createReviewsModule({
    database: prisma,
  });

  const notificationsModule = createNotificationsModule({
    database: prisma,
  });

  const adminModule = createAdminModule({
    database: prisma,
    ordersService: ordersModule.service,
    inventoryService: inventoryModule.service,
    reviewsService: reviewsModule.service,
  });

  const apiRouter = Router();
  apiRouter.use('/health', healthModule.router);
  apiRouter.use('/auth', authModule.router);
  apiRouter.use('/users', usersModule.router);
  apiRouter.use('/catalog', catalogModule.router);
  apiRouter.use('/inventory', inventoryModule.router);
  apiRouter.use('/cart', cartModule.router);
  apiRouter.use('/wishlist', wishlistModule.router);
  apiRouter.use('/orders', ordersModule.router);
  apiRouter.use('/skin-profile', skinProfileModule.router);
  apiRouter.use('/skin-analysis', skinAnalysisModule.router);
  apiRouter.use('/recommendations', recommendationsModule.router);
  apiRouter.use('/reviews', reviewsModule.router);
  apiRouter.use('/products', reviewsModule.productRouter);
  apiRouter.use('/notifications', notificationsModule.router);
  apiRouter.use('/admin', adminModule.router);

  // Mount API router under configured prefix (e.g. /api/v1)
  app.use(config.API_PREFIX, apiRouter);

  // Directly support root /api/* module routes as requested in specification
  if (config.API_PREFIX !== '/api') {
    app.use('/api/auth', authModule.router);
    app.use('/api/users', usersModule.router);
    app.use('/api/catalog', catalogModule.router);
    app.use('/api/inventory', inventoryModule.router);
    app.use('/api/cart', cartModule.router);
    app.use('/api/wishlist', wishlistModule.router);
    app.use('/api/orders', ordersModule.router);
    app.use('/api/skin-profile', skinProfileModule.router);
    app.use('/api/skin-analysis', skinAnalysisModule.router);
    app.use('/api/recommendations', recommendationsModule.router);
    app.use('/api/reviews', reviewsModule.router);
    app.use('/api/products', reviewsModule.productRouter);
    app.use('/api/notifications', notificationsModule.router);
    app.use('/api/admin', adminModule.router);
  }

  // ---- Swagger / OpenAPI Documentation ----
  if (config.SWAGGER_ENABLED) {
    const openApiSpec = createOpenApiSpec(appInfo, config.API_PREFIX);
    app.get('/api/docs.json', (_req, res) => {
      res.json(openApiSpec);
    });
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, { customSiteTitle: 'ORÈ CARE API Docs' }));
  }

  // ---- Fallback Middlewares ----
  app.use(notFoundMiddleware);
  app.use(createErrorHandler({ exposeInternalErrors: config.NODE_ENV !== 'production' }));

  return app;
}

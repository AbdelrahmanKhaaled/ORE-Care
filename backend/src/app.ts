import path from 'node:path';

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
import { createPermissionGuard } from '@/common/middlewares/permission.middleware.js';
import { createErpModule } from '@/modules/erp/erp.module.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import {
  InbucoNotificationService,
  notificationConfigFromEnv,
  type NotificationConfig,
} from '@/modules/erp/inbuco.notifications.js';
import { OrderEventBus } from '@/modules/orders/order-events.js';

/** The single INBUCO notifications address (register it in INBUCO as the store's notifications URL). */
export const INBUCO_NOTIFICATIONS_PATH = '/integrations/inbuco/notifications';
/** Inbound Logestechs shipment-status webhook (registered with PUT /secure/integration/webhook; see LOGESTECHS_WEBHOOK_SETUP.md). */
export const LOGESTECHS_WEBHOOK_PATH = '/integrations/logestechs/webhook';
import { JobQueue, JobType } from '@/modules/jobs/job-queue.js';
import { PermissionsRepository } from '@/modules/permissions/permissions.repository.js';
import { createAuditModule } from '@/modules/audit/audit.module.js';
import { createAuthModule } from '@/modules/auth/auth.module.js';
import { createOtpSender } from '@/modules/auth/otp-sender.js';
import { createBannersModule } from '@/modules/banners/banners.module.js';
import { createCartModule } from '@/modules/cart/cart.module.js';
import { createCatalogModule } from '@/modules/catalog/catalog.module.js';
import { createCouponsModule } from '@/modules/coupons/coupons.module.js';
import { createFeatureRoutes, featuresFromEnv } from '@/modules/features/features.js';
import { createHealthModule } from '@/modules/health/health.module.js';
import { createLegalModule } from '@/modules/legal/legal.module.js';
import { createInventoryModule } from '@/modules/inventory/inventory.module.js';
import { createLoyaltyModule } from '@/modules/loyalty/loyalty.module.js';
import { createNotificationsModule, type PushNotificationsConfig } from '@/modules/notifications/notifications.module.js';
import { createOrdersModule } from '@/modules/orders/orders.module.js';
import type { OrderIntegration } from '@/modules/integrations/order-integration.service.js';
import { logger } from '@/common/utils/logger.js';
import { shipmentCreationEnabled } from '@/modules/integrations/shipment.service.js';
import type { LogestechsClient } from '@/modules/integrations/logestechs.client.js';
import { SocketNotificationChannel } from '@/modules/realtime/notification-realtime.channel.js';
import type { RealtimeGateway } from '@/modules/realtime/realtime.gateway.js';
import { createRecommendationsModule } from '@/modules/recommendations/recommendations.module.js';
import { createReviewsModule } from '@/modules/reviews/reviews.module.js';
import { createSettingsModule } from '@/modules/settings/settings.module.js';
import { createSkinAnalysisModule } from '@/modules/skin-analysis/skin-analysis.module.js';
import { OperationalCounters } from '@/modules/skin-intelligence/counters.js';
import { createSkinIntelligenceAdmin } from '@/modules/skin-intelligence/skin-intelligence.module.js';
import { createSkinProfileModule } from '@/modules/skin-profile/skin-profile.module.js';
import { createRoutineModule } from '@/modules/skin-routine/routine.module.js';
import { UPLOADS_ROUTE } from '@/modules/uploads/uploads.service.js';
import { createUsersModule } from '@/modules/users/users.module.js';
import { createWishlistModule } from '@/modules/wishlist/wishlist.module.js';

export interface AppDependencies {
  orderIntegration?: OrderIntegration;
  shippingClient?: LogestechsClient;
  config: Env;
  appInfo: AppInfo;
  prisma: PrismaClient;
  /** Socket.IO gateway for live notifications; attached to the HTTP server by `server.ts`. */
  realtime?: RealtimeGateway;
  /** INBUCO storefront reads (defaults to the client configured from the environment). */
  erpSource?: InbucoCatalogSource;
  /** INBUCO notification credentials (defaults to INBUCO_NOTIFY_KEY / INBUCO_WEBHOOK_SECRET / INBUCO_CONNECTION_ID). */
  notificationConfig?: NotificationConfig;
  /** Internal order events (order.preparing is the boundary for the future Shipment Gateway). */
  orderEvents?: OrderEventBus;
  /** Push overrides (tests inject a fake FCM client); defaults to FIREBASE_SERVICE_ACCOUNT_PATH. */
  push?: Omit<PushNotificationsConfig, 'serviceAccountPath'>;
  /** Durable job queue (tests may inject one with a controlled clock); defaults to one on `prisma`. */
  jobs?: JobQueue;
}

export function createApp({
  config, appInfo, prisma, realtime, orderIntegration, shippingClient, erpSource, notificationConfig, orderEvents = new OrderEventBus(), push,
  jobs = new JobQueue(prisma),
}: AppDependencies): Express {
  const app = express();

  // Basic security and proxy configuration
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Global Core Middlewares
  app.use(helmet());
  app.use(cors(createCorsOptions(config.CORS_ORIGINS)));
  app.use(requestLoggerMiddleware);
  // INBUCO notifications need the RAW body (x-signature is an HMAC of the exact bytes), so they are mounted before the
  // JSON parser. Their handler is attached below, once the services exist.
  const inbucoNotifications = Router();
  const logestechsWebhook = Router();
  for (const prefix of new Set([config.API_PREFIX, '/api'])) {
    app.use(`${prefix}${INBUCO_NOTIFICATIONS_PATH}`, express.raw({ type: () => true, limit: '10mb' }), inbucoNotifications);
    // Raw body as well: the delivery is hashed for duplicate detection on its exact bytes.
    app.use(`${prefix}${LOGESTECHS_WEBHOOK_PATH}`, express.raw({ type: () => true, limit: '1mb' }), logestechsWebhook);
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Uploaded images are embedded by the dashboard and storefront, which run on other origins.
  app.use(
    UPLOADS_ROUTE,
    express.static(path.resolve(config.UPLOADS_DIR), {
      index: false,
      dotfiles: 'deny',
      maxAge: '30d',
      immutable: true,
      setHeaders: (res) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      },
    }),
  );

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
    } catch {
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

  const auditModule = createAuditModule(prisma);
  const features = featuresFromEnv(config);

  const authModule = createAuthModule({
    database: prisma,
    auditService: auditModule.service,
    otpRateLimitEnabled: config.OTP_RATE_LIMIT_ENABLED,
    otpProvider: { provider: config.OTP_PROVIDER, mockCode: config.MOCK_OTP_CODE, nodeEnv: config.NODE_ENV },
    otpSender: createOtpSender(config),
  });

  const usersModule = createUsersModule({
    database: prisma,
    auditService: auditModule.service,
  });

  const catalogModule = createCatalogModule({
    database: prisma,
  });

  const inventoryModule = createInventoryModule({
    database: prisma,
    auditService: auditModule.service,
  });

  const couponsModule = createCouponsModule({
    database: prisma,
    auditService: auditModule.service,
  });

  const cartModule = createCartModule({
    database: prisma,
    inventoryService: inventoryModule.service,
    couponsService: couponsModule.service,
    onLineAdded: (userId, productId, lineId) => void recommendationsModule.behaviour.cartLineAdded(userId, productId, lineId),
  });

  const wishlistModule = createWishlistModule({
    database: prisma,
  });

  const notificationsModule = createNotificationsModule({
    database: prisma,
    ...(realtime && { realtime: new SocketNotificationChannel(realtime) }),
    // Order/system notifications are also pushed to the user's registered devices through FCM when configured.
    push: { serviceAccountPath: config.FIREBASE_SERVICE_ACCOUNT_PATH, ...push },
    jobs,
  });

  const loyaltyModule = createLoyaltyModule({
    database: prisma,
  });

  const reviewsModule = createReviewsModule({
    database: prisma,
    notifications: notificationsModule.service,
  });

  // Shipping fee / free-shipping threshold: one service for checkout pricing and the admin settings API.
  const settingsModule = createSettingsModule({
    database: prisma,
    auditService: auditModule.service,
  });

  const ordersModule = createOrdersModule({
    integration: orderIntegration,
    shippingClient,
    idempotencyRequired: config.ORDER_IDEMPOTENCY_REQUIRED,
    database: prisma,
    inventoryService: inventoryModule.service,
    loyaltyService: loyaltyModule.service,
    couponsService: couponsModule.service,
    notifications: notificationsModule.service,
    reviews: reviewsModule.service,
    cartService: cartModule.service,
    auditService: auditModule.service,
    shippingPricer: settingsModule.shippingSettings,
    events: orderEvents,
    jobs,
  });

  const skinProfileModule = createSkinProfileModule({
    database: prisma,
  });

  const skinAnalysisModule = createSkinAnalysisModule({
    database: prisma,
  });

  const counters = new OperationalCounters(prisma);
  const routineModule = createRoutineModule({
    database: prisma,
    cartService: cartModule.service,
    auditService: auditModule.service,
    jobs,
    notifications: notificationsModule.service,
    released: features.skinRoutine,
    count: counters.add,
  });

  const recommendationsModule = createRecommendationsModule({
    database: prisma,
    auditService: auditModule.service,
    jobs,
    features,
    secret: config.JWT_ACCESS_SECRET,
    routines: routineModule.service,
    count: counters.add,
  });

  const legalModule = createLegalModule();

  const bannersModule = createBannersModule({
    database: prisma,
    auditService: auditModule.service,
  });

  const adminModule = createAdminModule({
    database: prisma,
    ordersService: ordersModule.service,
    inventoryService: inventoryModule.service,
    reviewsService: reviewsModule.service,
    auditService: auditModule.service,
    loyaltyService: loyaltyModule.service,
    couponsService: couponsModule.service,
    bannersService: bannersModule.service,
    accountDeletionService: usersModule.accountDeletion,
    shippingSettingsService: settingsModule.shippingSettings,
    uploads: { directory: config.UPLOADS_DIR, publicBaseUrl: config.PUBLIC_BASE_URL },
    recommendations: recommendationsModule.admin,
    skinIntelligence: createSkinIntelligenceAdmin({
      database: prisma, auditService: auditModule.service, jobs, features, refresh: recommendationsModule.refresh, settings: recommendationsModule.settings,
    }),
  });

  const erpModule = createErpModule({
    database: prisma, permit: createPermissionGuard(new PermissionsRepository(prisma)), ...(erpSource && { source: erpSource }),
  });
  const notificationService = new InbucoNotificationService(prisma, erpModule.service, ordersModule.service, orderEvents,
    notificationConfig ?? notificationConfigFromEnv());
  inbucoNotifications.post('/', async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const { httpStatus, body } = await notificationService.handle(raw, req.headers);
    res.status(httpStatus).json(body);
  });

  logestechsWebhook.post('/', async (req, res) => {
    if (!ordersModule.webhooks) {
      res.status(503).json({ received: false, error: 'Webhook is not enabled' });
      return;
    }
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const { httpStatus, body } = await ordersModule.webhooks.handle(raw, req.headers);
    res.status(httpStatus).json(body);
  });

  // order.preparing is the Shipment Gateway handoff: a DELIVERY order gets its Logestechs package through the durable
  // SHIPMENT_CREATE job (deduplicated per order, never called inside a database transaction, retried / dead-lettered).
  // The automatic PREPARING step after INBUCO's approval enqueues the same job in its own transaction; both paths converge.
  orderEvents.onOrderPreparing(async (event) => {
    if (event.fulfillmentType !== 'DELIVERY') return;
    if (!shipmentCreationEnabled()) {
      logger.info(`Order ${event.orderNumber}: Logestechs shipment creation is disabled; create it from the order page when enabled`);
      return;
    }
    const key = `shipment-create:${event.orderId}`;
    await jobs.enqueue(JobType.SHIPMENT_CREATE, key, { orderId: event.orderId }, { maxAttempts: 6 });
    jobs.kick(key);
  });

  /** Read by server.ts to arm the optional status poller; tests never start timers. */
  app.locals.shipments = ordersModule.shipments;
  /** Read by server.ts to start the durable job worker (tests drive the queue directly). */
  app.locals.jobs = jobs;
  /** Read by server.ts to schedule the regular refresh of the recommendation totals. */
  app.locals.recommendationRefresh = recommendationsModule.refresh;
  /** Written every few seconds; server.ts writes what is left before it stops. */
  app.locals.counters = counters;
  /** Reusable FCM sender (offers / Flash Deals, future system notifications): `sendOfferNotification`, `sendToUsers`. */
  app.locals.push = notificationsModule.push;

  const featureRouter = createFeatureRoutes(features);
  const apiRouter = Router();
  apiRouter.use('/features', featureRouter);
  apiRouter.use('/health', healthModule.router);
  apiRouter.use('/auth', authModule.router);
  apiRouter.use('/auth', usersModule.accountRouter);
  apiRouter.use('/users', usersModule.router);
  apiRouter.use('/catalog', catalogModule.router);
  apiRouter.use('/inventory', inventoryModule.router);
  apiRouter.use('/cart', cartModule.router);
  apiRouter.use('/wishlist', wishlistModule.router);
  apiRouter.use('/orders', ordersModule.router);
  apiRouter.use('/loyalty', loyaltyModule.router);
  apiRouter.use('/skin-profile', skinProfileModule.router);
  apiRouter.use('/skin-analysis', skinAnalysisModule.router);
  apiRouter.use('/recommendations', recommendationsModule.router);
  apiRouter.use('/routines', routineModule.router);
  apiRouter.use('/reviews', reviewsModule.router);
  apiRouter.use('/products', catalogModule.productRouter);
  apiRouter.use('/products', reviewsModule.productRouter);
  apiRouter.use('/notifications', notificationsModule.router);
  apiRouter.use('/banners', bannersModule.router);
  apiRouter.use('/legal', legalModule.router);
  apiRouter.use('/admin/erp', erpModule.router);
  apiRouter.use('/admin', adminModule.router);

  // Mount API router under configured prefix (e.g. /api/v1)
  app.use(config.API_PREFIX, apiRouter);

  // Directly support root /api/* module routes as requested in specification
  if (config.API_PREFIX !== '/api') {
    app.use('/api/features', featureRouter);
    app.use('/api/auth', authModule.router);
    app.use('/api/auth', usersModule.accountRouter);
    app.use('/api/users', usersModule.router);
    app.use('/api/catalog', catalogModule.router);
    app.use('/api/inventory', inventoryModule.router);
    app.use('/api/cart', cartModule.router);
    app.use('/api/wishlist', wishlistModule.router);
    app.use('/api/orders', ordersModule.router);
    app.use('/api/loyalty', loyaltyModule.router);
    app.use('/api/skin-profile', skinProfileModule.router);
    app.use('/api/skin-analysis', skinAnalysisModule.router);
    app.use('/api/recommendations', recommendationsModule.router);
    app.use('/api/routines', routineModule.router);
    app.use('/api/reviews', reviewsModule.router);
    app.use('/api/products', catalogModule.productRouter);
    app.use('/api/products', reviewsModule.productRouter);
    app.use('/api/notifications', notificationsModule.router);
    app.use('/api/banners', bannersModule.router);
    app.use('/api/legal', legalModule.router);
    app.use('/api/admin/erp', erpModule.router);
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

import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import { createPermissionGuard } from '../../common/middlewares/permission.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { AuditRepository } from '../audit/audit.repository.js';
import { createAuditModule } from '../audit/audit.module.js';
import type { AuditService } from '../audit/audit.service.js';
import { CartRepository } from '../cart/cart.repository.js';
import { CartService } from '../cart/cart.service.js';
import { CouponsRepository } from '../coupons/coupons.repository.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { PermissionsRepository } from '../permissions/permissions.repository.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { LoyaltyRepository } from '../loyalty/loyalty.repository.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import { OrdersController } from './orders.controller.js';
import { ProviderHttp } from '../integrations/provider-http.js';
import { InbucoClient } from '../integrations/inbuco.client.js';
import { OrderIntegrationService, type OrderIntegration } from '../integrations/order-integration.service.js';
import { ReturnsRepository } from '../returns/returns.repository.js';
import { ReturnsService } from '../returns/returns.service.js';
import { createReturnsRoutes } from '../returns/returns.routes.js';
import { RefundRequestsRepository } from '../refund-requests/refund-requests.repository.js';
import { RefundRequestsService } from '../refund-requests/refund-requests.service.js';
import { createRefundRequestsRoutes } from '../refund-requests/refund-requests.routes.js';
import { AfterSalesService } from '../after-sales/after-sales.service.js';
import { createAfterSalesRoutes } from '../after-sales/after-sales.routes.js';
import { AppError } from '../../common/errors/AppError.js';
import { describeLogestechsError, LogestechsClient } from '../integrations/logestechs.client.js';
import { ShipmentService, shipmentCreationEnabled } from '../integrations/shipment.service.js';
import { LogestechsWebhookService } from '../integrations/logestechs-webhook.service.js';
import { JobType, NonRetryableJobError, type JobQueue } from '../jobs/job-queue.js';
import { logger } from '../../common/utils/logger.js';
import { ShippingQuoteService } from '../integrations/shipping-quote.service.js';
import { IntegrationReconciliationService } from '../integrations/integration-reconciliation.service.js';
import { createIntegrationOpsRoutes } from '../integrations/integration-ops.routes.js';
import { createShippingRoutes } from '../integrations/shipping.routes.js';
import { createSettingsModule } from '../settings/settings.module.js';
import type { ShippingPricer } from '../settings/shipping-pricing.js';
import type { OrderEventBus } from './order-events.js';
import { OrdersRepository } from './orders.repository.js';
import { createOrdersRoutes } from './orders.routes.js';
import { createLifecycleRoutes } from './lifecycle.routes.js';
import { type OrderReviewWriter, OrdersService, type ReorderCart } from './orders.service.js';

export interface OrdersModuleDependencies {
  integration?: OrderIntegration;
  database: PrismaClient;
  inventoryService?: InventoryService;
  loyaltyService?: LoyaltyService;
  couponsService?: CouponsService;
  authMiddleware?: RequestHandler;
  /** Customer notifications for order lifecycle events; omitted means no notifications. */
  notifications?: NotificationPublisher;
  /** Saves order ratings as product reviews; omitted means ratings stay on the order only. */
  reviews?: OrderReviewWriter;
  /** The customer's cart, filled by reorders. */
  cartService?: ReorderCart;
  auditService?: AuditService;
  /** Logestechs client override (tests); defaults to the env-configured client. */
  shippingClient?: LogestechsClient;
  /** POST /orders requires an Idempotency-Key header (ORDER_IDEMPOTENCY_REQUIRED). */
  idempotencyRequired?: boolean;
  /** Shipping pricing; defaults to the admin-editable shipping settings stored in `app_settings`. */
  shippingPricer?: ShippingPricer;
  /** Receives `order.preparing` when an administrator moves an order to PREPARING. */
  events?: OrderEventBus;
  /** Durable job queue (outbox, scheduler). The application always passes one; tests may omit it. */
  jobs?: JobQueue;
}

export interface OrdersModule {
  router: Router;
  service: OrdersService;
  repository: OrdersRepository;
  controller: OrdersController;
  shipments: ShipmentService;
  webhooks: LogestechsWebhookService | null;
}

/**
 * Initializes and wires the Orders Feature Module.
 */
export function createOrdersModule({
  database,
  inventoryService,
  loyaltyService,
  couponsService,
  authMiddleware,
  notifications,
  reviews,
  cartService,
  auditService,
  integration,
  shippingClient,
  idempotencyRequired = false,
  shippingPricer,
  events,
  jobs,
}: OrdersModuleDependencies): OrdersModule {
  const repository = new OrdersRepository(database);
  const inventory = inventoryService ?? new InventoryService(new InventoryRepository(database));
  const loyalty = loyaltyService ?? new LoyaltyService(new LoyaltyRepository(database));
  const coupons = couponsService ?? new CouponsService(new CouponsRepository(database));
  const cart = cartService ?? new CartService(new CartRepository(database), inventory, coupons);
  const provider = integration ?? new OrderIntegrationService(database, new InbucoClient(
    new ProviderHttp('Inbuco', process.env.INBUCO_BASE_URL,
      { 'x-api-key': process.env.INBUCO_STORE_API_KEY ?? process.env.INBUCO_API_KEY }),
    process.env.INBUCO_CONNECTION_ID,
    new ProviderHttp('Inbuco', process.env.INBUCO_BASE_URL, { 'x-webhook-token': process.env.INBUCO_WEBHOOK_SECRET }),
  ));
  const shipping = shippingClient ?? new LogestechsClient(new ProviderHttp('Logestechs', process.env.LOGESTECHS_BASE_URL,
    { 'X-API-Key': process.env.LOGESTECHS_API_KEY }, fetch, { describeError: describeLogestechsError }));
  const shipments = new ShipmentService(database, shipping);
  const shippingPricing = shippingPricer ?? createSettingsModule({ database, auditService }).shippingSettings;
  const service = new OrdersService(repository, inventory, loyalty, coupons, notifications, reviews, cart, provider, shipments,
    shippingPricing, events, jobs);
  shipments.attachOrders(service);
  const webhooks = jobs ? new LogestechsWebhookService(database, shipments, jobs) : null;
  if (jobs) registerOrderJobs(jobs, service, shipments, webhooks!);
  const audit = auditService ?? createAuditModule(database).service;
  const controller = new OrdersController(service, audit, idempotencyRequired);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const permit = createPermissionGuard(new PermissionsRepository(database));
  const router = createOrdersRoutes(controller, auth, permit);
  const returns = new ReturnsService(new ReturnsRepository(database), {
    validateContract() { throw AppError.serviceUnavailable('Logestechs has not documented returns after delivery or the return acceptance response; provider confirmation is required'); },
    async initiate() { throw AppError.serviceUnavailable('Logestechs delivered-return contract is not configured'); },
  }, notifications);
  // These routes have their own auth and permission guards.
  router.use(createReturnsRoutes(returns, auth, permit, audit));
  // One after-sales workflow: the policy engine (AfterSalesService) feeds the existing refund-request workflow, which re-evaluates
  // the policy under the order row lock for both the legacy refund endpoint and the new after-sales endpoint.
  const refundRepository = new RefundRequestsRepository(database);
  const afterSales = new AfterSalesService(database, (orderId) => refundRepository.getOrder(orderId));
  const refundRequests = new RefundRequestsService(refundRepository, notifications, undefined, () => afterSales.policy());
  router.use(createAfterSalesRoutes({ afterSales, requests: refundRequests, auth, permit, audit }));
  router.use(createRefundRequestsRoutes(refundRequests, auth, permit, audit));
  router.use(createShippingRoutes(shipping, new ShippingQuoteService(database, shipping), shipments, service, audit, auth, permit));
  router.use(createIntegrationOpsRoutes(new IntegrationReconciliationService(database, new AuditRepository(database)), auth, permit));
  router.use(createLifecycleRoutes({ service, jobs, webhooks, auth, permit, audit }));

  return {
    router,
    service,
    repository,
    controller,
    shipments,
    webhooks,
  };
}

/** Failure reasons of shipment creation that retrying cannot fix: an administrator must act (correct data, link, reconcile). */
const SHIPMENT_NON_RETRYABLE = new Set(['MISSING_DELIVERY_ADDRESS', 'UNSUPPORTED_SHIPMENT_TYPE', 'MISSING_PROVIDER_ADDRESS', 'SHIPMENT_NEEDS_RECONCILIATION',
  'SHIPMENT_CANCELLED', 'ERP_NOT_CONFIRMED']);
/** Reasons meaning the job is moot (order moved on, pickup, already created). */
const SHIPMENT_MOOT = new Set(['PICKUP_ORDER', 'ORDER_NOT_PREPARING']);

/**
 * Handlers of the order lifecycle jobs. Every handler re-reads the current state, so a retried, duplicated or late job can never
 * regress an order, create a second package or send a second notification.
 */
export function registerOrderJobs(jobs: JobQueue, service: OrdersService, shipments: ShipmentService, webhooks: LogestechsWebhookService): void {
  jobs.register(JobType.ORDER_NOTIFICATION, async (job) => { await service.processOrderNotificationJob(job); });

  jobs.register(JobType.ORDER_AUTO_PREPARE, async (job) => {
    const { orderId } = job.payload as { orderId: string };
    const outcome = await service.autoPrepare(orderId);
    // WAITING: the local confirmation has not committed yet; retried with backoff (dead-lettered if it never commits).
    if (outcome === 'WAITING') throw new Error('The order is still PENDING locally; waiting for the administrator confirmation to commit');
    return { kind: 'done', result: { outcome } };
  });

  jobs.register(JobType.SHIPMENT_CREATE, async (job, context) => {
    const { orderId } = job.payload as { orderId: string };
    // A stale attempt (lease reclaimed) never reaches the provider; the shipment row's own PROCESSING / UNKNOWN guard also
    // refuses a second creation while an earlier one may exist (unknown outcomes are reconciled, never re-created).
    if (!(await context.ownsClaim())) return { kind: 'done', result: { skipped: 'CLAIM_LOST' } };
    if (!shipmentCreationEnabled()) {
      logger.info(`Order ${orderId}: Logestechs shipment creation is disabled; create it from the order page when enabled`);
      return { kind: 'done', result: { skipped: 'SHIPMENT_CREATION_DISABLED' } };
    }
    try {
      const { created } = await shipments.createForOrder(orderId, null);
      return { kind: 'done', result: { created } };
    } catch (error) {
      const details = error instanceof AppError ? (error.details as { reason?: string; outcome?: string } | undefined) : undefined;
      if (details?.reason && SHIPMENT_MOOT.has(details.reason)) return { kind: 'done', result: { skipped: details.reason } };
      // A provider answer (explicit rejection or unknown outcome) is never retried blindly: a package may exist.
      if (details?.outcome === 'FAILED' || details?.outcome === 'UNKNOWN') {
        throw new NonRetryableJobError(`Logestechs creation ${details.outcome}: reconcile or retry from the order page`, { outcome: details.outcome });
      }
      if (details?.reason && SHIPMENT_NON_RETRYABLE.has(details.reason)) throw new NonRetryableJobError(error instanceof Error ? error.message : details.reason);
      throw error; // NOT_SENT (provider not configured), SHIPMENT_IN_PROGRESS, database errors: retried with backoff
    }
  });

  jobs.register(JobType.ORDER_AUTO_COMPLETE, async (job, { now }) => {
    const { orderId } = job.payload as { orderId: string };
    const result = await service.runAutoCompletion(orderId, now);
    if (result.outcome === 'NOT_DUE' && result.dueAt) return { kind: 'reschedule', runAt: result.dueAt, free: true, note: 'Not due yet' };
    if (result.outcome === 'BLOCKED') {
      return { kind: 'reschedule', runAt: new Date(now.getTime() + 24 * 3_600_000), free: true, note: 'Suspended by an open dispute or carrier exception' };
    }
    return { kind: 'done', result: { outcome: result.outcome } };
  });

  jobs.register(JobType.LOGESTECHS_WEBHOOK, (job) => webhooks.process(job));
}

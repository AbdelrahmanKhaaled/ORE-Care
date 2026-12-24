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
import { AppError } from '../../common/errors/AppError.js';
import { describeLogestechsError, LogestechsClient } from '../integrations/logestechs.client.js';
import { ShipmentService } from '../integrations/shipment.service.js';
import { ShippingQuoteService } from '../integrations/shipping-quote.service.js';
import { IntegrationReconciliationService } from '../integrations/integration-reconciliation.service.js';
import { createIntegrationOpsRoutes } from '../integrations/integration-ops.routes.js';
import { createShippingRoutes } from '../integrations/shipping.routes.js';
import { createSettingsModule } from '../settings/settings.module.js';
import type { ShippingPricer } from '../settings/shipping-pricing.js';
import type { OrderEventBus } from './order-events.js';
import { OrdersRepository } from './orders.repository.js';
import { createOrdersRoutes } from './orders.routes.js';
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
}

export interface OrdersModule {
  router: Router;
  service: OrdersService;
  repository: OrdersRepository;
  controller: OrdersController;
  shipments: ShipmentService;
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
    shippingPricing, events);
  shipments.attachOrders(service);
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
  router.use(createRefundRequestsRoutes(new RefundRequestsService(new RefundRequestsRepository(database), notifications), auth, permit, audit));
  router.use(createShippingRoutes(shipping, new ShippingQuoteService(database, shipping), shipments, service, audit, auth, permit));
  router.use(createIntegrationOpsRoutes(new IntegrationReconciliationService(database, new AuditRepository(database)), auth, permit));

  return {
    router,
    service,
    repository,
    controller,
    shipments,
  };
}

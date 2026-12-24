import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { IDEMPOTENCY_KEY_HEADER, parseIdempotencyKey } from '../../common/utils/idempotency.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { OrderStatus } from '../../generated/prisma/enums.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import { orderStatusAuditEntry, previousStatusOf } from './orders.audit.js';
import type { OrderActor, OrdersService } from './orders.service.js';
import type {
  AdminOrderListQueryInput,
  CancelOrderBodyInput,
  CreateOrderBodyInput,
  CreateOrderReviewBodyInput,
  OrderIdParamInput,
  OrderListQueryInput,
  UpdateOrderStatusBodyInput,
  ConfirmOrderBodyInput,
} from './orders.validation.js';

export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly auditService: AuditService,
    /** true: POST /orders must carry an Idempotency-Key header. */
    private readonly idempotencyRequired = false,
  ) {}

  /**
   * Creates a cash-on-delivery order from the current user's cart.
   * POST /api/orders
   */
  createOrder = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const body = getValidated<CreateOrderBodyInput>(req, 'body');
    // Validated after the body, so a malformed request never reaches (or consumes) an idempotency key.
    const key = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER), this.idempotencyRequired);
    const { order, replayed } = await this.ordersService.placeOrder(actor.id, body, key);
    if (key) res.setHeader('Idempotency-Replayed', String(replayed));
    sendSuccess(res, order, 'Order placed successfully', 201);
  };

  /**
   * Prices the current cart for an address without placing the order.
   * POST /api/orders/preview
   */
  previewOrder = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const body = getValidated<CreateOrderBodyInput>(req, 'body');
    const result = await this.ordersService.previewOrder(actor.id, body);
    sendSuccess(res, result, 'Order preview calculated successfully', 200);
  };

  /**
   * Lists the current user's orders.
   * GET /api/orders
   */
  getMyOrders = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const query = getValidated<OrderListQueryInput>(req, 'query');
    const result = await this.ordersService.getMyOrders(actor.id, query);
    sendSuccess(res, result, 'Orders retrieved successfully', 200);
  };

  /**
   * Retrieves order details (own orders for customers, any order for admins).
   * GET /api/orders/:id
   */
  getOrderDetails = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const params = getValidated<OrderIdParamInput>(req, 'params');
    const result = await this.ordersService.getOrderDetails(actor, params.id);
    sendSuccess(res, result, 'Order retrieved successfully', 200);
  };

  /**
   * Cancels the current user's order before it leaves the store (policy 5.1).
   * POST /api/orders/:id/cancel  (body: optional reasonCode / reason; optional Idempotency-Key header)
   * DELETE /api/orders/:id        (same cancellation without a body; kept for existing clients)
   */
  cancelOrder = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const params = getValidated<OrderIdParamInput>(req, 'params');
    const body = req.method === 'POST' ? getValidated<CancelOrderBodyInput>(req, 'body') : {};
    // Validated after the body, so a malformed request never reaches (or consumes) an idempotency key.
    const key = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER), false);
    const { order, replayed } = await this.ordersService.cancelOrder(actor.id, params.id, body, key);
    if (key) res.setHeader('Idempotency-Replayed', String(replayed));
    if (!replayed) {
      await this.auditService.log({
        ...auditContextFromRequest(req),
        ...orderStatusAuditEntry(order, previousStatusOf(order), order.cancellation?.reason ?? undefined),
        newValue: {
          status: order.status,
          orderNumber: order.orderNumber,
          actorType: 'CUSTOMER',
          reasonCode: order.cancellation?.reasonCode ?? null,
          reason: order.cancellation?.reason ?? null,
          refundRequired: order.cancellation?.refundRequired ?? false,
        },
      });
    }
    sendSuccess(res, order, 'Order cancelled successfully', 200);
  };

  confirmReceipt = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const { id } = getValidated<OrderIdParamInput>(req, 'params');
    sendSuccess(res, await this.ordersService.confirmReceipt(actor.id, id), 'Receipt confirmed');
  };

  /**
   * Rates the current user's delivered order.
   * POST /api/orders/:id/review
   */
  createOrderReview = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const params = getValidated<OrderIdParamInput>(req, 'params');
    const body = getValidated<CreateOrderReviewBodyInput>(req, 'body');
    const result = await this.ordersService.createOrderReview(actor.id, params.id, body);
    sendSuccess(res, result, 'Order rated successfully', 201);
  };

  /**
   * Adds the products of the current user's order to their cart at today's prices.
   * POST /api/orders/:id/reorder
   */
  reorder = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const params = getValidated<OrderIdParamInput>(req, 'params');
    const result = await this.ordersService.reorder(actor.id, params.id);
    sendSuccess(res, result, 'Order products added to your cart', 200);
  };

  /**
   * Lists all orders with pagination and optional status filter.
   * GET /api/orders/admin/all
   */
  getAllOrders = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AdminOrderListQueryInput>(req, 'query');
    const result = await this.ordersService.getAllOrders(query);
    sendSuccess(res, result, 'Orders retrieved successfully', 200);
  };

  /**
   * Confirms a pending order and deducts inventory.
   * PATCH /api/orders/:id/confirm
   */
  confirmOrder = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const params = getValidated<OrderIdParamInput>(req, 'params');
    const body = getValidated<ConfirmOrderBodyInput>(req, 'body');
    const result = await this.ordersService.confirmOrder(actor.id, params.id, body.note);
    await this.auditService.log({
      ...auditContextFromRequest(req),
      ...orderStatusAuditEntry(result, OrderStatus.PENDING, body.note),
    });
    sendSuccess(res, result, 'Order confirmed successfully', 200);
  };

  configurePickup = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<OrderIdParamInput>(req, 'params');
    const body = getValidated<{ branchId: string; estimatedReadyAt?: Date }>(req, 'body');
    const result = await this.ordersService.configurePickup(id, body);
    await this.auditService.log({ ...auditContextFromRequest(req), action: 'ORDER_PICKUP_CONFIGURED', module: 'ORDERS',
      entityType: 'Order', entityId: id, newValue: { branchId: body.branchId, estimatedReadyAt: body.estimatedReadyAt?.toISOString() ?? null } });
    sendSuccess(res, result, 'Pickup branch saved');
  };

  listPickupBranches = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.ordersService.listPickupBranches(), 'Pickup branches retrieved');
  };

  /**
   * Advances an order along the fulfillment lifecycle.
   * PATCH /api/orders/:id/status
   */
  updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
    const actor = this.requireActor(req);
    const params = getValidated<OrderIdParamInput>(req, 'params');
    const body = getValidated<UpdateOrderStatusBodyInput>(req, 'body');
    const result = await this.ordersService.updateOrderStatus(actor.id, params.id, body);
    await this.auditService.log({
      ...auditContextFromRequest(req),
      ...orderStatusAuditEntry(result, previousStatusOf(result), body.note),
    });
    sendSuccess(res, result, 'Order status updated successfully', 200);
  };

  private requireActor(req: Request): OrderActor {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return { id: req.user.id, role: req.user.role };
  }
}

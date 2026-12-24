import { OrderStatus } from '../../../generated/prisma/enums.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import { orderStatusAuditEntry } from '../../orders/orders.audit.js';
import type { OrdersService } from '../../orders/orders.service.js';
import type { OrderDetailResponse } from '../../orders/orders.types.js';
import type { AdminActor, AdminOrdersResponse } from '../admin.types.js';
import type { AdminOrderListQueryInput, AdminOrderStatusBodyInput } from '../admin.validation.js';
import type { AdminOrdersRepository } from './orders.repository.js';

/**
 * Thin admin facade over the Orders module: all state transitions, stock deduction
 * and status history stay in `OrdersService`.
 */
export class AdminOrdersService {
  constructor(
    private readonly adminOrdersRepository: AdminOrdersRepository,
    private readonly ordersService: OrdersService,
    private readonly auditService: AuditService,
  ) {}

  async listOrders(query: AdminOrderListQueryInput): Promise<AdminOrdersResponse> {
    const [orders, counts] = await Promise.all([
      this.ordersService.getAllOrders(query),
      this.adminOrdersRepository.countByStatus(query.fulfillmentType),
    ]);

    return {
      ...orders,
      statusCounts: Object.fromEntries(counts.map((c) => [c.status, c.count])),
    };
  }

  async getOrder(actor: AdminActor, orderId: string): Promise<OrderDetailResponse> {
    return this.ordersService.getOrderDetails(actor, orderId);
  }

  async updateStatus(
    actor: AdminActor,
    orderId: string,
    input: AdminOrderStatusBodyInput,
    audit: AuditActorContext,
  ): Promise<OrderDetailResponse> {
    const previousStatus = await this.adminOrdersRepository.findStatus(orderId);
    const updated =
      input.status === OrderStatus.CONFIRMED
        ? await this.ordersService.confirmOrder(actor.id, orderId, input.note)
        : input.status === OrderStatus.CANCELLED
          ? await this.ordersService.cancelOrderAsAdmin(actor.id, orderId, input.note, input.reasonCode)
          : await this.ordersService.updateOrderStatus(actor.id, orderId, input);

    await this.auditService.log({ ...audit, ...orderStatusAuditEntry(updated, previousStatus, input.note, input.reasonCode) });
    return updated;
  }
}

import { OrderStatus } from '../../../generated/prisma/enums.js';
import { ORDER_CURRENCY, type OrdersService } from '../../orders/orders.service.js';
import type { DashboardResponse } from '../admin.types.js';
import type { DashboardRepository } from './dashboard.repository.js';

const LOW_STOCK_PREVIEW = 10;
const RECENT_ORDERS = 5;
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export class DashboardService {
  constructor(
    private readonly dashboardRepository: DashboardRepository,
    private readonly ordersService: OrdersService,
  ) {}

  async getDashboard(): Promise<DashboardResponse> {
    const [users, statusCounts, revenue, lowStock, recentOrders] = await Promise.all([
      this.dashboardRepository.countCustomers(),
      this.dashboardRepository.countOrdersByStatus(),
      this.dashboardRepository.sumCompletedRevenue(),
      this.dashboardRepository.getLowStockVariants(LOW_STOCK_PREVIEW),
      this.ordersService.getAllOrders({ page: 1, limit: RECENT_ORDERS }),
    ]);

    const countFor = (status: OrderStatus) => statusCounts.find((s) => s.status === status)?.count ?? 0;

    return {
      totals: {
        users,
        orders: statusCounts.reduce((sum, s) => sum + s.count, 0),
        revenue,
        pendingOrders: countFor(OrderStatus.PENDING),
        deliveredOrders: countFor(OrderStatus.DELIVERED),
        lowStockVariants: lowStock.total,
      },
      currency: ORDER_CURRENCY,
      lowStock: lowStock.items.map((v) => ({
        variantId: v.id,
        sku: v.sku,
        productId: v.product.id,
        productName: v.product.name,
        quantityOnHand: v.inventory?.quantityOnHand ?? 0,
        lowStockThreshold: v.inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      })),
      recentOrders: recentOrders.items,
    };
  }
}

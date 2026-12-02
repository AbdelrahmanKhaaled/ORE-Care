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
      this.dashboardRepository.getLowStockProducts(LOW_STOCK_PREVIEW),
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
        lowStockProducts: lowStock.total,
      },
      currency: ORDER_CURRENCY,
      lowStock: lowStock.items.map((p) => {
        const erpAvailable = p.inventory?.erpAvailable ?? 0;
        const reservedQuantity = p.inventory?.reservedQuantity ?? 0;
        return {
          productId: p.id,
          productName: p.name,
          sku: p.sku,
          erpAvailable,
          reservedQuantity,
          sellable: Math.max(0, erpAvailable - reservedQuantity),
          lowStockThreshold: p.inventory?.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
        };
      }),
      recentOrders: recentOrders.items,
    };
  }
}

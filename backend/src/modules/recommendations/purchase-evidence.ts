import { Prisma } from '../../generated/prisma/client.js';

/**
 * What customers bought and kept, one row per order line: order_id, user_id, product_id, units, unit_price, placed_at, bought_at. The only
 * definition of a completed purchase for recommendations, popularity and the sales counter.
 *
 * Counts:   units of orders that were delivered or collected.
 * Does not: open and cancelled orders, orders refunded or returned as a whole, and units of a line that were refunded,
 *           exchanged or received back.
 */
export const keptPurchases = (where: Prisma.Sql = Prisma.empty): Prisma.Sql => Prisma.sql`
  SELECT o.id AS order_id, o.user_id, oi.product_id, oi.quantity - COALESCE(back.units, 0) AS units, oi.unit_price, o.placed_at, COALESCE(o.completed_at, o.placed_at) AS bought_at
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.id AND oi.product_id IS NOT NULL
  LEFT JOIN (
    SELECT ri.order_item_id, SUM(ri.quantity) AS units
    FROM refund_request_items ri JOIN refund_requests rr ON rr.id = ri.refund_request_id
    WHERE rr.status IN ('REFUNDED', 'EXCHANGED') OR (rr.status <> 'REJECTED' AND rr.return_received_at IS NOT NULL)
    GROUP BY ri.order_item_id
  ) back ON back.order_item_id = oi.id
  WHERE o.status IN ('DELIVERED', 'PICKED_UP') ${where}
    AND oi.quantity > COALESCE(back.units, 0)
    AND NOT EXISTS (SELECT 1 FROM refunds f WHERE f.order_id = o.id AND f.status = 'SUCCEEDED')
    AND NOT EXISTS (
      SELECT 1 FROM return_requests r
      WHERE r.order_id = o.id AND r.resolution = 'REFUND' AND r.status IN ('RETURNED', 'REFUND_PENDING', 'REFUNDED', 'COMPLETED')
    )`;

/** A date as seconds since 1970, so that no driver or session time zone can shift it. */
export const epoch = (column: Prisma.Sql) => Prisma.sql`TIMESTAMPDIFF(SECOND, '1970-01-01 00:00:00', ${column})`;
export const fromEpoch = (value: unknown) => new Date(Number(value) * 1000);

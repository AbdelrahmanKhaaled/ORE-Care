import { logger } from '../../common/utils/logger.js';

/**
 * Emitted after INBUCO's order.confirmed moved an order to PREPARING and the transaction committed.
 * This is the integration boundary for the future Shipment Gateway phase: a subscriber will create the shipment.
 * No Shipment or Payment Gateway is called in this phase.
 */
export interface OrderPreparingEvent {
  type: 'order.preparing';
  orderId: string;
  orderNumber: string;
  fulfillmentType: 'DELIVERY' | 'PICKUP';
  source: 'INBUCO_ORDER_CONFIRMED';
  /** INBUCO invoice number from order.confirmed, when provided. */
  erpInvoiceNumber: string | null;
  occurredAt: Date;
}

export type OrderPreparingHandler = (event: OrderPreparingEvent) => Promise<void> | void;

/**
 * Minimal in-process publisher. Handlers run after the commit; a failing handler is logged and never affects the
 * order or the INBUCO acknowledgement (the order is already PREPARING and recoverable by the future shipment phase).
 */
export class OrderEventBus {
  private readonly preparingHandlers: OrderPreparingHandler[] = [];

  onOrderPreparing(handler: OrderPreparingHandler): () => void {
    this.preparingHandlers.push(handler);
    return () => {
      const index = this.preparingHandlers.indexOf(handler);
      if (index >= 0) this.preparingHandlers.splice(index, 1);
    };
  }

  async publishOrderPreparing(event: OrderPreparingEvent): Promise<void> {
    if (this.preparingHandlers.length === 0) {
      logger.info(`Order ${event.orderNumber} is PREPARING (INBUCO confirmed); no shipment handler is registered yet`);
      return;
    }
    for (const handler of this.preparingHandlers) {
      try {
        await handler(event);
      } catch (error) {
        logger.error(`order.preparing handler failed for order ${event.orderNumber}`, error instanceof Error ? error.message : undefined);
      }
    }
  }
}

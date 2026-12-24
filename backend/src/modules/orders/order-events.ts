import { logger } from '../../common/utils/logger.js';

/**
 * Emitted after an administrator moved an order to PREPARING (which requires INBUCO's approval, `order.confirmed`) and the
 * transaction committed. Integration boundary of the Shipment Gateway: a subscriber may create the shipment.
 */
export interface OrderPreparingEvent {
  type: 'order.preparing';
  orderId: string;
  orderNumber: string;
  fulfillmentType: 'DELIVERY' | 'PICKUP';
  source: 'ADMIN_STATUS_UPDATE' | 'SYSTEM';
  /** INBUCO invoice number from the order.confirmed approval, when provided. */
  erpInvoiceNumber: string | null;
  occurredAt: Date;
}

export type OrderPreparingHandler = (event: OrderPreparingEvent) => Promise<void> | void;

/**
 * Minimal in-process publisher. Handlers run after the commit; a failing handler is logged and never affects the
 * order or the INBUCO acknowledgement (the order is already PREPARING and the shipment can be created from the order page).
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
      logger.info(`Order ${event.orderNumber} is PREPARING ; no shipment handler is registered yet`);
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

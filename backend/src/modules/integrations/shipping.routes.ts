import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { AppError } from '../../common/errors/AppError.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { orderIdParamSchema } from '../orders/orders.validation.js';
import type { OrdersRepository } from '../orders/orders.repository.js';
import { LOGESTECHS_LOOKUPS, type LogestechsClient } from './logestechs.client.js';

/** Staff-only outbound reads. Provider response envelopes stay unmodified until documented. */
export function createShippingRoutes(client: LogestechsClient, orders: OrdersRepository,
  auth: RequestHandler, permit: (code: string) => RequestHandler) {
  const router = Router();
  router.use('/admin/shipping', auth, requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_VIEW));
  const lookupParams = z.object({ kind: z.enum(Object.keys(LOGESTECHS_LOOKUPS) as [keyof typeof LOGESTECHS_LOOKUPS, ...Array<keyof typeof LOGESTECHS_LOOKUPS>]) });
  router.get('/admin/shipping/lookups/:kind', validate({ params: lookupParams }), async (req, res) => {
    const { kind } = getValidated<z.infer<typeof lookupParams>>(req, 'params');
    sendSuccess(res, await client.lookup(kind), 'Shipping lookup retrieved');
  });
  const locationParams = z.object({ locationId: z.string().trim().min(1).max(191) });
  router.get('/admin/shipping/regions/:locationId/cities', validate({ params: locationParams }), async (req, res) => {
    const { locationId } = getValidated<z.infer<typeof locationParams>>(req, 'params');
    sendSuccess(res, await client.cities(locationId), 'Shipping cities retrieved');
  });
  router.get('/admin/shipping/cities/:locationId/villages', validate({ params: locationParams }), async (req, res) => {
    const { locationId } = getValidated<z.infer<typeof locationParams>>(req, 'params');
    sendSuccess(res, await client.villages(locationId), 'Shipping villages retrieved');
  });
  router.post('/:id/shipment-cost', auth, requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema }), async (req, res) => {
      const { id } = getValidated<{ id: string }>(req, 'params');
      const order = await orders.getOrderById(id);
      if (!order) throw AppError.notFound('Order not found');
      if (order.fulfillmentType !== 'DELIVERY') throw AppError.badRequest('Pickup orders do not require shipping quotes');
      sendSuccess(res, await client.calculateCost(), 'Shipping quote calculated');
    });
  return router;
}

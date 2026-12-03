import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../../common/errors/AppError.js';
import { SHIPMENT_REFERENCE_MESSAGE, SHIPMENT_REFERENCE_PATTERN } from '../../common/utils/shipment-reference.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { OrdersService } from '../orders/orders.service.js';
import { orderIdParamSchema } from '../orders/orders.validation.js';
import type { LogestechsClient, PackageIdentifier } from './logestechs.client.js';
import type { ShipmentService } from './shipment.service.js';
import type { ShipmentQuoteInput, ShippingQuoteService } from './shipping-quote.service.js';

const providerId = (name: string) => z.coerce.number({ error: `${name} is required` }).int().positive().max(2_147_483_647);
const searchQuery = z.object({ search: z.string().trim().max(100).optional() });
const regionParams = z.object({ regionId: providerId('Region ID') });
const cityParams = z.object({ cityId: providerId('City ID') });
const villagesQuery = searchQuery.extend({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  cityId: providerId('City ID').optional(),
  regionId: providerId('Region ID').optional(),
});
const measure = z.number().positive().max(100_000).optional();
export const shipmentQuoteSchema = z.object({
  originBranchId: z.uuid({ error: 'Select the shipping branch' }),
  shipmentReference: z.string({ error: 'Shipment reference is required' }).trim()
    .regex(SHIPMENT_REFERENCE_PATTERN, SHIPMENT_REFERENCE_MESSAGE),
  originRegionId: providerId('Origin region'),
  destinationRegionId: providerId('Destination region'),
  destinationCityId: providerId('Destination city'),
  destinationVillageId: providerId('Destination village'),
  parcelTypeId: providerId('Parcel type').optional(),
  serviceTypeId: providerId('Service type').optional(),
  vehicleTypeId: providerId('Vehicle type').optional(),
  weight: measure, length: measure, width: measure, depth: measure,
}).strict();

/** Exactly one of the identifiers the documented status/cancel endpoints accept. */
export const linkShipmentSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  barcode: z.string().trim().min(1).max(100).optional(),
  invoice: z.string().trim().min(1).max(100).optional(),
}).strict().refine((value) => Object.values(value).filter(Boolean).length === 1, 'Provide exactly one of id, barcode or invoice');

/**
 * Staff-only Logestechs reads and quotes. The API key stays on the backend; responses are normalized
 * to `{ id, name, arabicName }` items and provider IDs submitted for a quote are re-validated server side.
 */
export function createShippingRoutes(client: LogestechsClient, quotes: ShippingQuoteService,
  shipments: ShipmentService, orders: OrdersService, audit: AuditService, auth: RequestHandler, permit: (code: string) => RequestHandler) {
  const router = Router();
  router.use('/admin/shipping', auth, requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_VIEW));

  router.get('/admin/shipping/regions', validate({ query: searchQuery }), async (req, res) => {
    const { search } = getValidated<z.infer<typeof searchQuery>>(req, 'query');
    sendSuccess(res, await client.regions(search), 'Shipping regions retrieved');
  });
  router.get('/admin/shipping/regions/:regionId/cities', validate({ params: regionParams, query: searchQuery }), async (req, res) => {
    const { regionId } = getValidated<z.infer<typeof regionParams>>(req, 'params');
    const { search } = getValidated<z.infer<typeof searchQuery>>(req, 'query');
    sendSuccess(res, await client.citiesOfRegion(regionId, search), 'Shipping cities retrieved');
  });
  router.get('/admin/shipping/cities', validate({ query: searchQuery }), async (req, res) => {
    const { search } = getValidated<z.infer<typeof searchQuery>>(req, 'query');
    sendSuccess(res, await client.cities(search), 'Shipping cities retrieved');
  });
  router.get('/admin/shipping/cities/:cityId/villages', validate({ params: cityParams, query: searchQuery }), async (req, res) => {
    const { cityId } = getValidated<z.infer<typeof cityParams>>(req, 'params');
    const { search } = getValidated<z.infer<typeof searchQuery>>(req, 'query');
    sendSuccess(res, await client.villagesOfCity(cityId, search), 'Shipping villages retrieved');
  });
  router.get('/admin/shipping/villages', validate({ query: villagesQuery }), async (req, res) => {
    sendSuccess(res, await client.villages(getValidated<z.infer<typeof villagesQuery>>(req, 'query')), 'Shipping villages retrieved');
  });
  router.get('/admin/shipping/service-types', async (_req, res) => {
    sendSuccess(res, await client.serviceTypes(), 'Shipping service types retrieved');
  });
  router.get('/admin/shipping/vehicle-types', async (_req, res) => {
    sendSuccess(res, await client.vehicleTypes(), 'Shipping vehicle types retrieved');
  });
  router.get('/admin/shipping/parcel-types', async (_req, res) => {
    sendSuccess(res, await client.parcelTypes(), 'Shipping parcel types retrieved');
  });

  router.post('/:id/shipment-cost', auth, requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: shipmentQuoteSchema }), async (req, res) => {
      const { id } = getValidated<{ id: string }>(req, 'params');
      const body = getValidated<ShipmentQuoteInput>(req, 'body');
      if (!req.user) throw AppError.unauthorized();
      try {
        await quotes.calculate(id, body, req.user.id);
      } finally {
        // Success and failure both change the stored quote state.
        await audit.log({ ...auditContextFromRequest(req), action: 'ORDER_SHIPPING_QUOTED', module: 'ORDERS',
          entityType: 'Order', entityId: id, newValue: { ...body } }).catch(() => undefined);
      }
      sendSuccess(res, await orders.getOrderDetails(req.user, id), 'Shipping quote calculated');
    });

  /** Runs one shipment action and returns the refreshed order; failures are audited too because they change stored state. */
  const shipmentAction = (action: string, run: (id: string, actorId: string, body: unknown) => Promise<unknown>, message: string, withBody = false) =>
    [auth, requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_UPDATE_STATUS),
      validate(withBody ? { params: orderIdParamSchema, body: linkShipmentSchema } : { params: orderIdParamSchema }),
      async (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => {
        const { id } = getValidated<{ id: string }>(req, 'params');
        if (!req.user) throw AppError.unauthorized();
        try {
          await run(id, req.user.id, withBody ? getValidated<unknown>(req, 'body') : undefined);
        } finally {
          await audit.log({ ...auditContextFromRequest(req), action, module: 'ORDERS', entityType: 'Order', entityId: id }).catch(() => undefined);
        }
        sendSuccess(res, await orders.getOrderDetails(req.user, id), message);
      }] as const;

  router.post('/:id/shipment', ...shipmentAction('ORDER_SHIPMENT_CREATED', (id, actor) => shipments.createForOrder(id, actor), 'Shipment created'));
  router.post('/:id/shipment/sync-status', ...shipmentAction('ORDER_SHIPMENT_STATUS_SYNCED', (id) => shipments.syncStatus(id), 'Shipment status synchronized'));
  router.post('/:id/shipment/cancel', ...shipmentAction('ORDER_SHIPMENT_CANCELLED', (id) => shipments.cancelForOrder(id), 'Shipment cancellation processed'));
  router.post('/:id/shipment/link', ...shipmentAction('ORDER_SHIPMENT_LINKED', (id, _actor, body) => shipments.linkExisting(id, body as PackageIdentifier),
    'Shipment linked', true));
  return router;
}

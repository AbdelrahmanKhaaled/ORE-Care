import { Router, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/AppError.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { IDEMPOTENCY_KEY_HEADER, parseIdempotencyKey } from '../../common/utils/idempotency.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { orderIdParamSchema } from '../orders/orders.validation.js';
import type { ReturnsService } from './returns.service.js';
import {
  createRefundSchema, createReturnSchema, payoutDetailsSchema, refundListQuerySchema, refundResultSchema,
  returnListQuerySchema, returnProgressSchema, returnReviewSchema,
  type CreateRefundInput, type CreateReturnInput, type PayoutDetailsInput, type RefundListQuery, type RefundResultInput,
  type ReturnListQuery, type ReturnProgressInput, type ReturnReviewInput,
} from './returns.validation.js';

const admin = requireRole('ADMIN', 'SUPER_ADMIN');

export function createReturnsRoutes(service: ReturnsService, auth: RequestHandler, permit: (code: string) => RequestHandler, audit: AuditService) {
  const router = Router();
  router.use(auth);
  const user = (req: { user?: { id: string } }) => {
    if (!req.user) throw AppError.unauthorized();
    return req.user.id;
  };
  const id = (req: Parameters<typeof getValidated>[0]) => getValidated<{ id: string }>(req, 'params').id;
  const view = permit(PermissionCode.ORDERS_VIEW);
  const mutate = permit(PermissionCode.ORDERS_UPDATE_STATUS);
  const record = (req: Parameters<typeof auditContextFromRequest>[0], action: string, entityType: string, entityId: string, newValue?: Record<string, string | number | boolean | null>) =>
    audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action, entityType, entityId, newValue });

  // ----- customer (identity only ever from the token) -----
  router.post('/:id/returns', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema, body: createReturnSchema }), async (req, res) => {
    const userId = user(req);
    const key = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER), false);
    const result = await service.request(userId, id(req), getValidated<CreateReturnInput>(req, 'body'), key);
    if (key) res.setHeader('Idempotency-Replayed', String(result.replayed));
    sendSuccess(res, await service.viewForCustomer(result.id), result.replayed ? 'Return request already submitted' : 'Return request submitted', result.replayed ? 200 : 201);
  });
  router.get('/:id/returns', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema }), async (req, res) => {
    sendSuccess(res, await service.getOwn(user(req), id(req)), 'Return request retrieved');
  });
  router.put('/:id/refund/payout', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema, body: payoutDetailsSchema }), async (req, res) => {
    sendSuccess(res, await service.submitPayoutDetails(user(req), id(req), getValidated<PayoutDetailsInput>(req, 'body')), 'Payout details saved');
  });

  // ----- administrator: returns -----
  router.get('/admin/return-requests', admin, view, validate({ query: returnListQuerySchema }), async (req, res) => {
    sendSuccess(res, await service.list(getValidated<ReturnListQuery>(req, 'query')), 'Return requests retrieved');
  });
  router.get('/admin/return-requests/:id', admin, view, validate({ params: orderIdParamSchema }), async (req, res) => {
    sendSuccess(res, await service.getAdmin(id(req)), 'Return request retrieved');
  });
  router.patch('/admin/return-requests/:id', admin, mutate, validate({ params: orderIdParamSchema, body: returnReviewSchema }), async (req, res) => {
    const body = getValidated<ReturnReviewInput>(req, 'body');
    const { result, changed } = await service.review(user(req), id(req), body);
    // Audit only the call that performed the transition; a repeated identical decision is a 200 no-op with no audit row.
    if (changed) await record(req, `RETURN_${body.status}`, 'ReturnRequest', id(req), { status: body.status, note: body.note ?? null });
    sendSuccess(res, result, 'Return request reviewed');
  });
  router.post('/admin/return-requests/:id/shipment', admin, mutate, validate({ params: orderIdParamSchema }), async (req, res) => {
    const result = await service.initiate(user(req), id(req));
    await record(req, 'RETURN_SHIPMENT_INITIATED', 'ReturnRequest', id(req));
    sendSuccess(res, result, 'Return shipment initiated');
  });
  router.patch('/admin/return-requests/:id/status', admin, mutate, validate({ params: orderIdParamSchema, body: returnProgressSchema }), async (req, res) => {
    const body = getValidated<ReturnProgressInput>(req, 'body');
    const result = await service.advance(user(req), id(req), body);
    await record(req, `RETURN_${body.status}`, 'ReturnRequest', id(req), { status: body.status, note: body.note ?? null, restock: body.restock ?? null });
    sendSuccess(res, result, 'Return request status updated');
  });
  router.post('/admin/return-requests/:id/refund', admin, mutate, validate({ params: orderIdParamSchema, body: createRefundSchema }), async (req, res) => {
    const body = getValidated<CreateRefundInput>(req, 'body');
    const result = await service.createRefund(user(req), id(req), body);
    await record(req, 'REFUND_CREATED', 'ReturnRequest', id(req), { amount: body.amount, note: body.note ?? null });
    sendSuccess(res, result, 'Refund created', 201);
  });

  // ----- administrator: refunds (payout destination is never returned or audited) -----
  router.get('/admin/refunds', admin, view, validate({ query: refundListQuerySchema }), async (req, res) => {
    sendSuccess(res, await service.listRefunds(getValidated<RefundListQuery>(req, 'query')), 'Refunds retrieved');
  });
  router.get('/admin/refunds/:id', admin, view, validate({ params: orderIdParamSchema }), async (req, res) => {
    sendSuccess(res, await service.getRefund(id(req)), 'Refund retrieved');
  });
  /** Decrypts the customer's payout destination for a payout operator (permission REFUNDS_REVEAL_PAYOUT); audited first, never logged. */
  router.get('/admin/refunds/:id/payout-destination', admin, permit(PermissionCode.REFUNDS_REVEAL_PAYOUT), validate({ params: orderIdParamSchema }), async (req, res) => {
    await audit.logOrThrow({ ...auditContextFromRequest(req), module: 'ORDERS', action: 'REFUND_PAYOUT_DESTINATION_REVEALED', entityType: 'Refund', entityId: id(req) });
    const value = await service.revealRefundDestination(id(req));
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, value, 'Payout destination retrieved');
  });
  router.post('/admin/refunds/:id/process', admin, mutate, validate({ params: orderIdParamSchema }), async (req, res) => {
    const result = await service.startRefund(id(req));
    await record(req, 'REFUND_PROCESSING', 'Refund', id(req));
    sendSuccess(res, result, 'Refund processing started');
  });
  router.post('/admin/refunds/:id/result', admin, mutate, validate({ params: orderIdParamSchema, body: refundResultSchema }), async (req, res) => {
    const body = getValidated<RefundResultInput>(req, 'body');
    const result = await service.recordRefundResult(user(req), id(req), body);
    await record(req, `REFUND_${body.outcome}`, 'Refund', id(req), { outcome: body.outcome, payoutReference: body.payoutReference ?? null, error: body.error ?? null });
    sendSuccess(res, result, 'Refund result recorded');
  });
  router.post('/admin/refunds/:id/retry', admin, mutate, validate({ params: orderIdParamSchema }), async (req, res) => {
    const result = await service.retryRefund(id(req));
    await record(req, 'REFUND_RETRY', 'Refund', id(req));
    sendSuccess(res, result, 'Refund queued for retry');
  });
  return router;
}

import { Router, type RequestHandler } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { IDEMPOTENCY_KEY_HEADER, parseIdempotencyKey } from '../../common/utils/idempotency.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import { orderIdParamSchema } from '../orders/orders.validation.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { RefundRequestsService } from './refund-requests.service.js';
import {
  createRefundRequestSchema, refundRequestIdParamSchema, refundRequestIdsParamSchema, refundRequestListQuerySchema, refundRequestPayoutSchema,
  refundRequestProcessSchema, refundRequestResultSchema, refundRequestReviewSchema,
  type CreateRefundRequestInput, type RefundRequestListQuery, type RefundRequestPayoutInput, type RefundRequestProcessInput,
  type RefundRequestResultInput, type RefundRequestReviewInput,
} from './refund-requests.validation.js';

const admin = requireRole('ADMIN', 'SUPER_ADMIN');

/**
 * Post-delivery refund requests.
 *  Customer: GET|POST /orders/:id/refund-requests, PUT /orders/:id/refund-requests/:requestId/payout
 *  Admin:    GET /orders/admin/refund-requests[/:id], PATCH /orders/admin/refund-requests/:id (approve | reject),
 *            POST .../:id/process (start the payout), POST .../:id/result (record how the payout ended)
 * The admin routes are registered first: `/admin/refund-requests` would otherwise match `/:id/refund-requests`.
 */
export function createRefundRequestsRoutes(service: RefundRequestsService, auth: RequestHandler, permit: (code: string) => RequestHandler, audit: AuditService) {
  const router = Router();
  router.use(auth);
  const user = (req: { user?: { id: string } }) => {
    if (!req.user) throw AppError.unauthorized();
    return req.user.id;
  };
  const id = (req: Parameters<typeof getValidated>[0]) => getValidated<{ id: string }>(req, 'params').id;
  const view = permit(PermissionCode.ORDERS_VIEW);
  const mutate = permit(PermissionCode.ORDERS_UPDATE_STATUS);
  const record = (req: Parameters<typeof auditContextFromRequest>[0], action: string, entityId: string, newValue?: Record<string, string | number | boolean | null>) =>
    audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action, entityType: 'RefundRequest', entityId, newValue });

  // ----- administrator (payout destination is never returned or audited) -----
  /**
   * @openapi
   * /orders/admin/refund-requests:
   *   get:
   *     summary: List post-delivery refund requests (admin)
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: status, schema: { type: string, enum: [REQUESTED, APPROVED, REJECTED, PROCESSING, REFUNDED, FAILED, UNKNOWN] } }
   *       - { in: query, name: orderId, schema: { type: string, format: uuid } }
   *       - { in: query, name: page, schema: { type: integer, minimum: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100 } }
   *     responses:
   *       200: { description: "Paginated refund requests with items, history and the masked payout destination" }
   */
  router.get('/admin/refund-requests', admin, view, validate({ query: refundRequestListQuerySchema }), async (req, res) => {
    sendSuccess(res, await service.list(getValidated<RefundRequestListQuery>(req, 'query')), 'Refund requests retrieved');
  });
  router.get('/admin/refund-requests/:id', admin, view, validate({ params: refundRequestIdParamSchema }), async (req, res) => {
    sendSuccess(res, await service.getAdmin(id(req)), 'Refund request retrieved');
  });
  /**
   * @openapi
   * /orders/admin/refund-requests/{id}:
   *   patch:
   *     summary: Approve or reject a refund request (admin)
   *     description: >
   *       APPROVED only accepts the request (`moneyReturned` stays false); the payout is a separate step. `note` is customer-facing
   *       (notification + timeline) and required to reject. `approvedAmount` defaults to the requested amount and can never exceed it
   *       (409 REFUND_APPROVED_ABOVE_REQUESTED) nor what remains of the paid amount (409 REFUND_EXCEEDS_PAID). Repeating the same decision is a 200 no-op.
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [status]
   *             properties:
   *               status: { type: string, enum: [APPROVED, REJECTED] }
   *               note: { type: string, maxLength: 255 }
   *               approvedAmount: { type: number }
   *     responses:
   *       200: { description: "Reviewed" }
   *       409: { description: "Invalid transition (REFUND_REQUEST_INVALID_STATE), REFUND_APPROVED_ABOVE_REQUESTED or REFUND_EXCEEDS_PAID" }
   */
  router.patch('/admin/refund-requests/:id', admin, mutate, validate({ params: refundRequestIdParamSchema, body: refundRequestReviewSchema }), async (req, res) => {
    const body = getValidated<RefundRequestReviewInput>(req, 'body');
    const { result, changed } = await service.review(user(req), id(req), body);
    if (changed) await record(req, `REFUND_REQUEST_${body.status}`, id(req), { status: body.status, note: body.note ?? null, approvedAmount: body.approvedAmount ?? null });
    sendSuccess(res, result, 'Refund request reviewed');
  });
  /**
   * @openapi
   * /orders/admin/refund-requests/{id}/process:
   *   post:
   *     summary: Start the payout of an approved (or failed) refund request (admin)
   *     description: APPROVED | FAILED -> PROCESSING. Needs the customer's payout details for cash-on-delivery orders (409 REFUND_PAYOUT_DETAILS_MISSING). UNKNOWN requests are reconciled through /result, never retried.
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200: { description: "Payout claimed" }
   *       409: { description: "REFUND_REQUEST_INVALID_STATE" }
   */
  router.post('/admin/refund-requests/:id/process', admin, mutate, validate({ params: refundRequestIdParamSchema, body: refundRequestProcessSchema }), async (req, res) => {
    const body = getValidated<RefundRequestProcessInput>(req, 'body');
    const result = await service.startProcessing(user(req), id(req), body.note);
    await record(req, 'REFUND_REQUEST_PROCESSING', id(req), { note: body.note ?? null });
    sendSuccess(res, result, 'Refund processing started');
  });
  /**
   * @openapi
   * /orders/admin/refund-requests/{id}/result:
   *   post:
   *     summary: Record the outcome of a refund payout (admin)
   *     description: PROCESSING (or UNKNOWN) -> REFUNDED (payoutReference required) | FAILED | UNKNOWN. The order payment becomes REFUNDED only when the whole paid amount has been paid back.
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200: { description: "Recorded" }
   *       409: { description: "REFUND_REQUEST_INVALID_STATE" }
   */
  router.post('/admin/refund-requests/:id/result', admin, mutate, validate({ params: refundRequestIdParamSchema, body: refundRequestResultSchema }), async (req, res) => {
    const body = getValidated<RefundRequestResultInput>(req, 'body');
    const result = await service.recordResult(user(req), id(req), body);
    await record(req, `REFUND_REQUEST_${body.outcome}`, id(req), { outcome: body.outcome, payoutReference: body.payoutReference ?? null, payoutConfirmed: body.confirmPayoutCompleted ?? null, error: body.error ?? null, note: body.note ?? null });
    sendSuccess(res, result, 'Refund result recorded');
  });

  /**
   * @openapi
   * /orders/admin/refund-requests/{id}/payout-destination:
   *   get:
   *     summary: Reveal the customer's payout destination to pay a refund (payout operators only)
   *     description: >
   *       Decrypts the IBAN / e-wallet id. Requires the REFUNDS_REVEAL_PAYOUT permission (SUPER_ADMIN always passes), only while the request is
   *       APPROVED, PROCESSING, FAILED or UNKNOWN. Every call is audited (actor, request, time; never the value) BEFORE the value is returned
   *       and the response is `Cache-Control: no-store`.
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200: { description: "{ payoutMethod, destination, payoutMask }" }
   *       403: { description: "Missing REFUNDS_REVEAL_PAYOUT" }
   *       409: { description: "No destination to reveal in this state" }
   *       500: { description: "PAYOUT_DECRYPTION_FAILED (tampered or wrongly keyed value)" }
   *       503: { description: "PAYOUT_ENCRYPTION_NOT_CONFIGURED" }
   */
  router.get('/admin/refund-requests/:id/payout-destination', admin, permit(PermissionCode.REFUNDS_REVEAL_PAYOUT), validate({ params: refundRequestIdParamSchema }), async (req, res) => {
    // Audit first: if the audit write fails the value is not disclosed.
    await audit.logOrThrow({ ...auditContextFromRequest(req), module: 'ORDERS', action: 'REFUND_PAYOUT_DESTINATION_REVEALED', entityType: 'RefundRequest', entityId: id(req) });
    const value = await service.revealDestination(id(req));
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, value, 'Payout destination retrieved');
  });

  // ----- customer (identity only ever from the token) -----
  /**
   * @openapi
   * /orders/{id}/refund-requests:
   *   get:
   *     summary: Refund eligibility of an order and its refund requests (customer)
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200: { description: "\"{ eligibility: { eligible, reason, paidAmount, refundableAmount, items[] }, requests[] }\"" }
   *   post:
   *     summary: Request a full or partial refund of a delivered / collected order (customer)
   *     description: >
   *       Delivery and pickup orders in DELIVERED / PICKED_UP with a PAID payment. Send item ids and quantities; the amount is
   *       computed by the server. Optional `Idempotency-Key` makes retries safe. 409 reasons: REFUND_ORDER_NOT_RECEIVED,
   *       REFUND_PAYMENT_NOT_PAID, REFUND_RETURN_EXISTS, REFUND_NOTHING_LEFT, REFUND_QUANTITY_EXCEEDED, REFUND_EXCEEDS_PAID.
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [items, reason]
   *             properties:
   *               items:
   *                 type: array
   *                 items: { type: object, required: [orderItemId, quantity], properties: { orderItemId: { type: string, format: uuid }, quantity: { type: integer, minimum: 1 } } }
   *               reasonCode: { type: string, enum: [CHANGE_OF_MIND, DEFECTIVE, DAMAGED, WRONG_ITEM] }
   *               reason: { type: string, maxLength: 1000 }
   *     responses:
   *       201: { description: "Refund request created (status REQUESTED)" }
   *       200: { description: "Idempotent replay" }
   */
  router.get('/:id/refund-requests', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema }), async (req, res) => {
    sendSuccess(res, await service.listForCustomer(user(req), id(req)), 'Refund requests retrieved');
  });
  router.post('/:id/refund-requests', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema, body: createRefundRequestSchema }), async (req, res) => {
    const key = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER), false);
    const result = await service.request(user(req), id(req), getValidated<CreateRefundRequestInput>(req, 'body'), key);
    if (key) res.setHeader('Idempotency-Replayed', String(result.replayed));
    sendSuccess(res, result.request, result.replayed ? 'Refund request already submitted' : 'Refund request submitted', result.replayed ? 200 : 201);
  });
  /**
   * @openapi
   * /orders/{id}/refund-requests/{requestId}/payout:
   *   put:
   *     summary: Provide the payout destination of a refund request (customer)
   *     description: IBAN or e-wallet; allowed while REQUESTED, APPROVED or FAILED. The destination is stored, never returned (only `payoutMask`) and cleared once REFUNDED.
   *     tags: [Refund requests]
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *       - { in: path, name: requestId, required: true, schema: { type: string, format: uuid } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [payoutMethod, destination]
   *             properties:
   *               payoutMethod: { type: string, enum: [IBAN, EWALLET] }
   *               destination: { type: string, minLength: 6, maxLength: 64 }
   *     responses:
   *       200: { description: "Saved (customer view, masked)" }
   *       409: { description: "REFUND_REQUEST_INVALID_STATE once a payout started" }
   */
  router.put('/:id/refund-requests/:requestId/payout', requireRole('CUSTOMER'), validate({ params: refundRequestIdsParamSchema, body: refundRequestPayoutSchema }), async (req, res) => {
    const { id: orderId, requestId } = getValidated<{ id: string; requestId: string }>(req, 'params');
    sendSuccess(res, await service.submitPayoutDetails(user(req), orderId, requestId, getValidated<RefundRequestPayoutInput>(req, 'body')), 'Payout details saved');
  });
  return router;
}

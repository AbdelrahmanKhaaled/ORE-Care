import { Router, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { IDEMPOTENCY_KEY_HEADER, parseIdempotencyKey } from '../../common/utils/idempotency.js';
import { sendSuccess } from '../../common/utils/response.js';
import { ReturnReason } from '../../generated/prisma/enums.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import { orderIdParamSchema } from '../orders/orders.validation.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { RefundRequestsService } from '../refund-requests/refund-requests.service.js';
import { MAX_IMAGE_BYTES } from '../uploads/uploads.service.js';
import type { AfterSalesService } from './after-sales.service.js';

const uuid = (label: string) => z.string({ message: `${label} is required` }).trim().pipe(z.uuid({ message: `${label} must be a valid UUID` }));
const text = (label: string, max: number, min = 1) =>
  z.string({ message: `${label} must be a string` }).trim().min(min, `${label} must be at least ${min} characters`).max(max, `${label} cannot exceed ${max} characters`);
const reasonCodes = Object.values(ReturnReason) as [ReturnReason, ...ReturnReason[]];

/** New after-sales submission. Strict: amounts, statuses, eligibility flags or user ids are rejected, never trusted. */
export const createAfterSalesRequestSchema = z
  .object({
    type: z.enum(['REFUND', 'EXCHANGE', 'CANCELLATION'], { message: 'Type must be REFUND, EXCHANGE or CANCELLATION' }),
    items: z.array(z.object({
      orderItemId: uuid('Order item ID'),
      quantity: z.number({ message: 'Quantity must be a number' }).int('Quantity must be a whole number').min(1, 'Quantity must be at least 1').max(1000, 'Quantity is too large'),
      /** EXCHANGE only: the replacement product (same product when omitted). */
      replacementProductId: uuid('Replacement product ID').optional(),
    }).strict()).max(50, 'A request cannot exceed 50 lines').optional(),
    reasonCode: z.enum(reasonCodes, { message: `Reason code must be one of: ${reasonCodes.join(', ')}` }).optional(),
    /** Customer note. */
    reason: text('Reason', 1000, 3),
    evidenceIds: z.array(uuid('Evidence ID')).max(10, 'At most 10 photos').default([]),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.type !== 'CANCELLATION' && (!data.items || data.items.length === 0)) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Select at least one item' });
    if (data.type === 'CANCELLATION' && data.items) ctx.addIssue({ code: 'custom', path: ['items'], message: 'A cancellation request covers the whole order' });
    if (data.type !== 'CANCELLATION' && !data.reasonCode) ctx.addIssue({ code: 'custom', path: ['reasonCode'], message: 'Reason code is required' });
    if (data.type !== 'EXCHANGE' && data.items?.some((item) => item.replacementProductId)) {
      ctx.addIssue({ code: 'custom', path: ['items'], message: 'Replacement products apply to exchanges only' });
    }
    const seen = new Set<string>();
    data.items?.forEach((item, index) => {
      const key = item.orderItemId.toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['items', index, 'orderItemId'], message: 'Each order item can only appear once' });
      seen.add(key);
    });
  });
export type CreateAfterSalesRequestInput = z.infer<typeof createAfterSalesRequestSchema>;

export const inspectionSchema = z.object({
  items: z.array(z.object({
    orderItemId: uuid('Order item ID'),
    receivedQuantity: z.number().int().min(0).max(1000),
    inspectionOutcome: z.enum(['RESELLABLE', 'OPENED', 'DAMAGED', 'DEFECTIVE', 'NOT_RECEIVED']),
  }).strict()).min(1).max(50),
  note: text('Note', 255).optional(),
}).strict().superRefine((data, ctx) => {
  const seen = new Set<string>();
  data.items.forEach((item, index) => {
    const key = item.orderItemId.toLowerCase();
    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['items', index, 'orderItemId'], message: 'Each line can only be inspected once' });
    seen.add(key);
    if ((item.inspectionOutcome === 'NOT_RECEIVED') !== (item.receivedQuantity === 0)) {
      ctx.addIssue({ code: 'custom', path: ['items', index, 'inspectionOutcome'], message: 'NOT_RECEIVED means 0 units; any other outcome needs at least 1 received unit' });
    }
  });
});

const evidenceParams = z.object({ id: uuid('Order ID'), evidenceId: uuid('Evidence ID') });
const requestEvidenceParams = z.object({ id: uuid('Refund request ID'), evidenceId: uuid('Evidence ID') });
const idParam = z.object({ id: uuid('ID') });

const singleImage = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 } }).single('file');
const evidenceUpload: RequestHandler = (req, res, next) => {
  singleImage(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      return next(AppError.validation([{ location: 'body', path: 'file', message: error.code === 'LIMIT_FILE_SIZE' ? 'Image must be 5 MB or smaller' : 'Send exactly one image in the "file" field' }]));
    }
    next(error);
  });
};

/** Private evidence is never cached by shared caches, never sniffed, and cannot run script. */
function sendEvidence(res: Response, file: { mimeType: string; content: Buffer }): void {
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Content-Disposition', 'inline');
  res.status(200).send(file.content);
}

/**
 * Policy-based after-sales API (docs/order-lifecycle/AFTER_SALES_API.md). Submission goes through the existing refund-request
 * workflow (one financial workflow), which re-evaluates the policy under the order row lock.
 */
export function createAfterSalesRoutes(deps: {
  afterSales: AfterSalesService;
  requests: RefundRequestsService;
  auth: RequestHandler;
  permit: (code: string) => RequestHandler;
  audit: AuditService;
}): Router {
  const { afterSales, requests, auth, permit, audit } = deps;
  const router = Router();
  router.use(auth);
  const admin = requireRole('ADMIN', 'SUPER_ADMIN');
  const view = permit(PermissionCode.ORDERS_VIEW);
  const mutate = permit(PermissionCode.ORDERS_UPDATE_STATUS);
  const customer = requireRole('CUSTOMER');
  const userId = (req: { user?: { id: string } }) => {
    if (!req.user) throw AppError.unauthorized();
    return req.user.id;
  };
  const record = (req: Parameters<typeof auditContextFromRequest>[0], action: string, entityId: string, newValue?: Record<string, string | number | boolean | null>) =>
    audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action, entityType: 'RefundRequest', entityId, newValue });

  // ----- administrators (registered before /:id routes) -----
  router.get('/admin/after-sales/policy', admin, view, async (_req, res) => {
    sendSuccess(res, await afterSales.policy(), 'After-sales policy retrieved');
  });
  router.get('/admin/after-sales/eligibility/:id', admin, view, validate({ params: idParam }), async (req, res) => {
    sendSuccess(res, await afterSales.eligibilityForAdmin(getValidated<{ id: string }>(req, 'params').id), 'Eligibility evaluated');
  });
  router.post('/admin/refund-requests/:id/inspection', admin, mutate, validate({ params: idParam, body: inspectionSchema }), async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const result = await requests.recordInspection(userId(req), id, getValidated<z.infer<typeof inspectionSchema>>(req, 'body'), await afterSales.policy());
    await record(req, 'AFTER_SALES_RETURN_INSPECTED', id);
    sendSuccess(res, result, 'Return inspection recorded');
  });
  router.post('/admin/refund-requests/:id/exchange/complete', admin, mutate, validate({ params: idParam, body: z.object({ note: text('Note', 255).optional() }).strict().default({}) }), async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const result = await requests.completeExchange(userId(req), id, getValidated<{ note?: string }>(req, 'body').note);
    await record(req, 'AFTER_SALES_EXCHANGE_COMPLETED', id);
    sendSuccess(res, result, 'Exchange completed');
  });
  router.post('/admin/refund-requests/:id/price-difference/settle', admin, mutate,
    validate({ params: idParam, body: z.object({ reference: text('Reference', 191) }).strict() }), async (req, res) => {
      const { id } = getValidated<{ id: string }>(req, 'params');
      const { reference } = getValidated<{ reference: string }>(req, 'body');
      const result = await requests.settlePriceDifference(userId(req), id, reference);
      await record(req, 'AFTER_SALES_PRICE_DIFFERENCE_SETTLED', id, { reference });
      sendSuccess(res, result, 'Price difference recorded as settled');
    });
  router.get('/admin/refund-requests/:id/evidence/:evidenceId', admin, view, validate({ params: requestEvidenceParams }), async (req, res) => {
    const { id, evidenceId } = getValidated<{ id: string; evidenceId: string }>(req, 'params');
    const request = await requests.getAdmin(id);
    await record(req, 'AFTER_SALES_EVIDENCE_VIEWED', id, { evidenceId });
    sendEvidence(res, await afterSales.readEvidence(request.orderId, evidenceId, null));
  });

  // ----- customer -----
  router.get('/:id/after-sales/eligibility', customer, validate({ params: orderIdParamSchema }), async (req, res) => {
    sendSuccess(res, await afterSales.eligibility(userId(req), getValidated<{ id: string }>(req, 'params').id), 'Eligibility evaluated');
  });
  router.post('/:id/after-sales/evidence', customer, validate({ params: orderIdParamSchema }), evidenceUpload, async (req, res) => {
    const file = (req as { file?: { buffer: Buffer; size: number } }).file;
    if (!file) throw AppError.validation([{ location: 'body', path: 'file', message: 'Send exactly one image in the "file" field' }]);
    const stored = await afterSales.uploadEvidence(userId(req), getValidated<{ id: string }>(req, 'params').id, file);
    sendSuccess(res, stored, 'Evidence uploaded', 201);
  });
  router.get('/:id/after-sales/evidence/:evidenceId', customer, validate({ params: evidenceParams }), async (req, res) => {
    const { id, evidenceId } = getValidated<{ id: string; evidenceId: string }>(req, 'params');
    sendEvidence(res, await afterSales.readEvidence(id, evidenceId, userId(req)));
  });
  router.get('/:id/after-sales/requests', customer, validate({ params: orderIdParamSchema }), async (req, res) => {
    sendSuccess(res, await requests.listForCustomer(userId(req), getValidated<{ id: string }>(req, 'params').id), 'After-sales requests retrieved');
  });
  router.post('/:id/after-sales/requests', customer, validate({ params: orderIdParamSchema, body: createAfterSalesRequestSchema }), async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<CreateAfterSalesRequestInput>(req, 'body');
    const key = parseIdempotencyKey(req.get(IDEMPOTENCY_KEY_HEADER), false);
    const items = body.type === 'CANCELLATION' ? [] : body.items!.map((item) => ({ orderItemId: item.orderItemId, quantity: item.quantity }));
    const replacements = new Map((body.items ?? []).map((item) => [item.orderItemId, item.replacementProductId ?? null]));
    const { request, replayed } = await requests.request(userId(req), id, { items, reasonCode: body.reasonCode, reason: body.reason }, key, {
      type: body.type, evidenceIds: body.evidenceIds, replacements, evidenceMode: 'REQUIRE', policy: await afterSales.policy(),
    });
    if (key) res.setHeader('Idempotency-Replayed', String(replayed));
    sendSuccess(res, request, replayed ? 'After-sales request already submitted' : 'After-sales request submitted', replayed ? 200 : 201);
  });

  return router;
}

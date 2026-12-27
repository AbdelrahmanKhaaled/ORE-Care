/**
 * Concurrency and financial-integrity checks against a REAL MySQL 8 (isolated QA container). The in-memory fake serializes
 * transactions; here InnoDB row locks, unique keys and conditional updates are what actually protect the data.
 */
import { createHmac } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';

const CONFIG = { notifyKey: 'k', webhookSecret: 's', connectionId: 'conn-1' };
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
let seq = 0;

async function seedUser(role: 'CUSTOMER' | 'SUPER_ADMIN') {
  const id = generateUuidV7();
  const n = Math.floor(10000000 + Math.random() * 89999999);
  const phoneE164 = `+2010${n}`;
  await prisma.user.create({ data: { id, fullName: `${role} ${n}`, phoneCountryCode: '+20', phoneNumber: `10${n}`, phoneE164, passwordHash: 'x', role, status: 'ACTIVE' } });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
}

/** A received order with 2 items (2 x 50, 1 x 100), PAID 205. */
async function seedReceived(userId: string, over: { status?: 'DELIVERED' | 'PICKED_UP'; paid?: string } = {}) {
  const id = generateUuidV7();
  const a = generateUuidV7(); const b = generateUuidV7();
  await prisma.order.create({ data: { id, orderNumber: `ORE-QA-${id.slice(-8)}`, userId, status: over.status ?? 'DELIVERED', fulfillmentType: over.status === 'PICKED_UP' ? 'PICKUP' : 'DELIVERY',
    currency: 'SAR', subtotalAmount: '200.00', totalAmount: over.paid ?? '205.00', customerName: 'QA', customerPhone: '0100', completedAt: new Date(),
    items: { create: [
      { id: a, productName: 'Serum', brandName: 'ORE', sku: 'S1', unitPrice: '50.00', quantity: 2, lineTotal: '100.00' },
      { id: b, productName: 'Cleanser', brandName: 'ORE', sku: 'C1', unitPrice: '100.00', quantity: 1, lineTotal: '100.00' }] },
    payments: { create: { id: generateUuidV7(), method: 'CASH_ON_DELIVERY', status: 'PAID', amount: over.paid ?? '205.00', currency: 'SAR', paidAt: new Date() } } } });
  return { id, a, b };
}

async function seedConfirmed(userId: string, fulfillmentType: 'DELIVERY' | 'PICKUP') {
  const id = generateUuidV7();
  await prisma.order.create({ data: { id, orderNumber: `ORE-QC-${id.slice(-8)}`, userId, status: 'CONFIRMED', fulfillmentType, currency: 'SAR', subtotalAmount: '100.00', totalAmount: '105.00',
    customerName: 'QA', customerPhone: '0100',
    items: { create: [{ id: generateUuidV7(), productName: 'Serum', brandName: 'ORE', sku: 'S1', unitPrice: '100.00', quantity: 1, lineTotal: '100.00' }] },
    payments: { create: { id: generateUuidV7(), method: 'CASH_ON_DELIVERY', status: 'PENDING', amount: '105.00', currency: 'SAR' } },
    erpSubmission: { create: { status: 'SUCCEEDED', attempts: 1, acceptedAt: new Date() } } } });
  const order = await prisma.order.findUniqueOrThrow({ where: { id } });
  return { id, orderNumber: order.orderNumber };
}

describe('real MySQL: concurrency and financial integrity', () => {
  let app: ReturnType<typeof createApp>;
  let customer: Awaited<ReturnType<typeof seedUser>>;
  let admin: Awaited<ReturnType<typeof seedUser>>;
  const notify = (data: unknown[], event = 'order.confirmed') => {
    const raw = JSON.stringify({ event, storeId: CONFIG.connectionId, sentAt: new Date(Date.UTC(2026, 11, 20, 10, 0, 0) + seq++ * 1000).toISOString(), data });
    return request(app).post('/api/integrations/inbuco/notifications')
      .set({ 'content-type': 'application/json', 'x-webhook-event': event, 'x-api-key': CONFIG.notifyKey, 'x-signature': createHmac('sha256', CONFIG.webhookSecret).update(raw).digest('hex') }).send(raw);
  };
  const status = (id: string, body: object, via: 'orders' | 'admin' = 'orders') =>
    request(app).patch(via === 'orders' ? `/api/orders/${id}/status` : `/api/admin/orders/${id}/status`).set(auth(admin.token)).send(body);

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    app = createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG });
    customer = await seedUser('CUSTOMER'); admin = await seedUser('SUPER_ADMIN');
  });
  afterAll(async () => { await prisma.$disconnect(); });

  describe('refund requests', () => {
    const ask = (orderId: string, items: object[], token = customer.token) => request(app).post(`/api/orders/${orderId}/refund-requests`).set(auth(token)).send({ items, reason: 'Broken on arrival' });
    const adm = (m: 'patch' | 'post', path: string, body: object) => request(app)[m](`/api/orders/admin/refund-requests${path}`).set(auth(admin.token)).send(body);

    it('20 simultaneous requests for the same units create exactly one', async () => {
      const o = await seedReceived(customer.id);
      const res = await Promise.all(Array.from({ length: 20 }, () => ask(o.id, [{ orderItemId: o.b, quantity: 1 }])));
      expect(res.filter((r) => r.status === 201)).toHaveLength(1);
      expect(res.filter((r) => r.status === 409)).toHaveLength(19);
      expect(res.filter((r) => ![201, 409].includes(r.status))).toHaveLength(0);
      expect(await prisma.refundRequest.count({ where: { orderId: o.id } })).toBe(1);
      expect(await prisma.refundRequestItem.count({ where: { refundRequest: { orderId: o.id } } })).toBe(1);
    });

    it('concurrent partial requests over distinct and overlapping units never claim more units or money than exist', async () => {
      const o = await seedReceived(customer.id);
      const calls = [
        ...Array.from({ length: 6 }, () => ask(o.id, [{ orderItemId: o.a, quantity: 1 }])), // only 2 units exist
        ...Array.from({ length: 4 }, () => ask(o.id, [{ orderItemId: o.b, quantity: 1 }])), // only 1 unit exists
      ];
      const res = await Promise.all(calls);
      expect(res.filter((r) => r.status === 201)).toHaveLength(3);
      const items = await prisma.refundRequestItem.findMany({ where: { refundRequest: { orderId: o.id } } });
      const qty = (id: string) => items.filter((i) => i.orderItemId === id).reduce((s, i) => s + i.quantity, 0);
      expect(qty(o.a)).toBe(2); expect(qty(o.b)).toBe(1);
      const total = (await prisma.refundRequest.findMany({ where: { orderId: o.id } })).reduce((s, r) => s + Number(r.requestedAmount), 0);
      expect(total).toBe(200);
      expect(total).toBeLessThanOrEqual(205);
    });

    it('cumulative approved amounts never exceed the paid amount (concurrent approvals on an under-paid order)', async () => {
      const o = await seedReceived(customer.id, { paid: '120.00' });
      const r1 = (await ask(o.id, [{ orderItemId: o.b, quantity: 1 }])).body.data.id as string; // requested 100
      // second request can only be created while paid-claimed allows; 20 left -> refused
      expect((await ask(o.id, [{ orderItemId: o.a, quantity: 1 }])).status).toBe(409);
      const [x, y] = await Promise.all([adm('patch', `/${r1}`, { status: 'APPROVED' }), adm('patch', `/${r1}`, { status: 'APPROVED' })]);
      expect([x.status, y.status]).toEqual([200, 200]); // identical decision: one effective, one no-op
      expect(await prisma.refundRequestHistory.count({ where: { refundRequestId: r1, toStatus: 'APPROVED' } })).toBe(1);
      const sum = (await prisma.refundRequest.findMany({ where: { orderId: o.id, status: { not: 'REJECTED' } } })).reduce((s, r) => s + Number(r.approvedAmount ?? r.requestedAmount), 0);
      expect(sum).toBeLessThanOrEqual(120);
    });

    it('opposite concurrent review decisions: exactly one wins and one history row exists', async () => {
      const o = await seedReceived(customer.id);
      const id = (await ask(o.id, [{ orderItemId: o.a, quantity: 1 }])).body.data.id as string;
      const res = await Promise.all([adm('patch', `/${id}`, { status: 'APPROVED' }), adm('patch', `/${id}`, { status: 'REJECTED', note: 'No' }), adm('patch', `/${id}`, { status: 'APPROVED' })]);
      const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id } });
      // Every response agrees with the single committed decision: same decision => 200 (no-op or winner), opposite => 409.
      for (const [r, wanted] of res.map((r, i) => [r, ['APPROVED', 'REJECTED', 'APPROVED'][i]] as const)) expect(r.status).toBe(row.status === wanted ? 200 : 409);
      expect(['APPROVED', 'REJECTED']).toContain(row.status);
      expect(await prisma.refundRequestHistory.count({ where: { refundRequestId: id, fromStatus: 'REQUESTED' } })).toBe(1);
    });

    it('payout: concurrent process claims one attempt; concurrent results record once; full refund flips the payment only when fully paid back', async () => {
      const o = await seedReceived(customer.id, { paid: '200.00' });
      const id = (await ask(o.id, [{ orderItemId: o.a, quantity: 2 }, { orderItemId: o.b, quantity: 1 }])).body.data.id as string;
      await adm('patch', `/${id}`, { status: 'APPROVED', note: 'ok' });
      // Returned-goods refunds are paid only after the inspection (policy 1.6).
      expect((await adm('post', `/${id}/inspection`, { items: [{ orderItemId: o.a, receivedQuantity: 2, inspectionOutcome: 'RESELLABLE' }, { orderItemId: o.b, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }] })).status).toBe(200);
      await request(app).put(`/api/orders/${o.id}/refund-requests/${id}/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: 'SA0380000000608010167519' });
      const proc = await Promise.all(Array.from({ length: 6 }, () => adm('post', `/${id}/process`, {})));
      expect(proc.filter((r) => r.status === 200)).toHaveLength(1);
      expect((await prisma.refundRequest.findUniqueOrThrow({ where: { id } })).attempts).toBe(1);
      const body = { outcome: 'REFUNDED', payoutReference: 'TRX-QA', confirmPayoutCompleted: true };
      const res = await Promise.all(Array.from({ length: 5 }, () => adm('post', `/${id}/result`, body)));
      expect(res.filter((r) => r.status === 200)).toHaveLength(1);
      const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: 'REFUNDED', payoutDestination: null, payoutReference: 'TRX-QA' });
      expect(await prisma.refundRequestHistory.count({ where: { refundRequestId: id, toStatus: 'REFUNDED' } })).toBe(1);
      expect((await prisma.payment.findFirstOrThrow({ where: { orderId: o.id } })).status).toBe('REFUNDED');
    });

    it('stores decimals exactly and the unique (request, item) key and foreign keys hold', async () => {
      const o = await seedReceived(customer.id);
      const id = (await ask(o.id, [{ orderItemId: o.a, quantity: 1 }])).body.data.id as string;
      const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id }, include: { items: true } });
      expect(row.requestedAmount.toString()).toBe('50');
      await expect(prisma.refundRequestItem.create({ data: { id: generateUuidV7(), refundRequestId: id, orderItemId: o.a, quantity: 1, unitPrice: '50.00', amount: '50.00' } })).rejects.toThrow();
      await expect(prisma.order.delete({ where: { id: o.id } })).rejects.toThrow(); // RESTRICT: an order with refund requests cannot disappear
    });

    it('customers can only read their own requests', async () => {
      const o = await seedReceived(customer.id);
      const other = await seedUser('CUSTOMER');
      expect((await request(app).get(`/api/orders/${o.id}/refund-requests`).set(auth(other.token))).status).toBe(404);
      expect((await ask(o.id, [{ orderItemId: o.a, quantity: 1 }], other.token)).status).toBe(404);
    });
  });

  describe('ERP approval gate with real row locks', () => {
    it.each(['DELIVERY', 'PICKUP'] as const)('%s: blocked before approval; the approval moves the order to PREPARING automatically', async (kind) => {
      const o = await seedConfirmed(customer.id, kind);
      const blocked = await status(o.id, { status: 'PREPARING' });
      expect(blocked.status).toBe(409); expect(blocked.body.error.details.reason).toBe('ERP_ORDER_APPROVAL_REQUIRED');
      expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('CONFIRMED');
      expect((await notify([{ orderId: o.id, orderNumber: o.orderNumber, branchId: 'b1' }])).body.results[0]).toMatchObject({ outcome: 'APPLIED', status: 'PREPARING' });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PREPARING');
      expect(await prisma.backgroundJob.count({ where: { type: 'SHIPMENT_CREATE', dedupeKey: `shipment-create:${o.id}` } })).toBe(kind === 'DELIVERY' ? 1 : 0);
      expect((await status(o.id, { status: 'PREPARING' }, 'admin')).status).toBe(409);
    });

    it('webhook racing the admin transition (30 trials): never PREPARING without a persisted approval, never twice', async () => {
      let applied = 0; let refused = 0;
      for (let i = 0; i < 30; i++) {
        const o = await seedConfirmed(customer.id, i % 2 ? 'PICKUP' : 'DELIVERY');
        const [s, w] = await Promise.all([status(o.id, { status: 'PREPARING' }), notify([{ orderId: o.id, orderNumber: o.orderNumber }])]);
        expect(w.status).toBe(200); expect(['PROCESSED']).toContain(w.body.status);
        const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { erpSubmission: true } });
        expect(order.erpSubmission?.erpConfirmedAt).toBeTruthy();
        // Whoever wins (admin after the approval, or the automatic step), the order is PREPARING exactly once.
        if (s.status === 200) applied++; else { refused++; expect(s.status).toBe(409); }
        expect(order.status).toBe('PREPARING');
        expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, toStatus: 'PREPARING', eventType: 'STATUS_CHANGED' } })).toBe(1);
      }
      console.info(`race trials: applied=${applied} refused=${refused}`);
    });

    it('simultaneous admin transitions across both endpoints: one PREPARING, one history row, one notification', async () => {
      const o = await seedConfirmed(customer.id, 'DELIVERY');
      await notify([{ orderId: o.id, orderNumber: o.orderNumber }]);
      const res = await Promise.all([status(o.id, { status: 'PREPARING' }), status(o.id, { status: 'PREPARING' }, 'admin'), status(o.id, { status: 'PREPARING' })]);
      expect(res.filter((r) => r.status === 200)).toHaveLength(0); // already PREPARING automatically
      expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, toStatus: 'PREPARING', eventType: 'STATUS_CHANGED' } })).toBe(1);
      const notes = await prisma.notification.findMany({ where: { userId: customer.id } });
      expect(notes.filter((n) => (n.data as { orderId?: string; status?: string } | null)?.orderId === o.id && (n.data as { status?: string }).status === 'PREPARING')).toHaveLength(1);
    });

    it('identical webhook deliveries in parallel are processed once', async () => {
      const o = await seedConfirmed(customer.id, 'PICKUP');
      const raw = JSON.stringify({ event: 'order.confirmed', storeId: CONFIG.connectionId, sentAt: '2026-12-21T10:00:00.000Z', data: [{ orderId: o.id, orderNumber: o.orderNumber, branchId: 'b1', invoice: { id: 'i1', number: 'INV-1' } }] });
      const send = () => request(app).post('/api/integrations/inbuco/notifications').set({ 'content-type': 'application/json', 'x-webhook-event': 'order.confirmed', 'x-api-key': CONFIG.notifyKey, 'x-signature': createHmac('sha256', CONFIG.webhookSecret).update(raw).digest('hex') }).send(raw);
      const res = await Promise.all(Array.from({ length: 8 }, send));
      expect(res.every((r) => [200, 409].includes(r.status))).toBe(true);
      expect(await prisma.erpWebhookEvent.count({ where: { eventType: 'order.confirmed', status: 'PROCESSED', entityIds: { equals: [o.id] } } })).toBeLessThanOrEqual(1);
      const sub = await prisma.erpOrderSubmission.findUniqueOrThrow({ where: { orderId: o.id } });
      expect(sub.erpConfirmedAt).toBeTruthy(); expect(sub.erpApprovalBranchId).toBe('b1');
      expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PREPARING');
      expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, toStatus: 'PREPARING', eventType: 'STATUS_CHANGED' } })).toBe(1);
    });

    it('bad signature and key are rejected on the real stack', async () => {
      const o = await seedConfirmed(customer.id, 'PICKUP');
      const raw = JSON.stringify({ event: 'order.confirmed', storeId: CONFIG.connectionId, sentAt: '2026-12-21T10:00:00.000Z', data: [{ orderId: o.id }] });
      const post = (key: string, sig: string) => request(app).post('/api/integrations/inbuco/notifications').set({ 'content-type': 'application/json', 'x-webhook-event': 'order.confirmed', 'x-api-key': key, 'x-signature': sig }).send(raw);
      expect((await post('wrong', createHmac('sha256', CONFIG.webhookSecret).update(raw).digest('hex'))).status).toBe(401);
      expect((await post(CONFIG.notifyKey, 'deadbeef')).status).toBe(401);
      expect((await prisma.erpOrderSubmission.findUniqueOrThrow({ where: { orderId: o.id } })).erpConfirmedAt).toBeNull();
    });
  });
});

describe('real MySQL: payout encryption, legacy migration and legacy ERP approval audit', () => {
  let app: ReturnType<typeof createApp>;
  let customer: Awaited<ReturnType<typeof seedUser>>;
  let superAdmin: Awaited<ReturnType<typeof seedUser>>;
  const IBAN = 'SA0380000000608010167519';

  beforeAll(async () => {
    app = createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG });
    customer = await seedUser('CUSTOMER'); superAdmin = await seedUser('SUPER_ADMIN');
  });

  it('stores ciphertext that fits the column, reveals only with the permission, and audits without the value', async () => {
    const { seedPermissions } = await import('../../prisma/seeds/permissions.seed.js');
    await seedPermissions(prisma);
    const o = await seedReceived(customer.id);
    const id = (await request(app).post(`/api/orders/${o.id}/refund-requests`).set(auth(customer.token)).send({ items: [{ orderItemId: o.b, quantity: 1 }], reason: 'Broken' })).body.data.id as string;
    await request(app).patch(`/api/orders/admin/refund-requests/${id}`).set(auth(superAdmin.token)).send({ status: 'APPROVED' });
    expect((await request(app).put(`/api/orders/${o.id}/refund-requests/${id}/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: IBAN })).status).toBe(200);
    const stored = (await prisma.refundRequest.findUniqueOrThrow({ where: { id } })).payoutDestination!;
    expect(stored).toMatch(/^enc:v1:k1:/); expect(stored).not.toContain(IBAN); expect(stored.length).toBeLessThanOrEqual(255);

    const plain = await seedUser('SUPER_ADMIN');
    const operator = await seedUser('SUPER_ADMIN');
    await prisma.user.updateMany({ where: { id: { in: [plain.id, operator.id] } }, data: { role: 'ADMIN' } });
    const perm = await prisma.permission.findUniqueOrThrow({ where: { code: 'REFUNDS_REVEAL_PAYOUT' } });
    await prisma.adminPermission.create({ data: { id: generateUuidV7(), userId: operator.id, permissionId: perm.id } });
    expect((await request(app).get(`/api/orders/admin/refund-requests/${id}/payout-destination`).set(auth(plain.token))).status).toBe(403);
    const ok = await request(app).get(`/api/orders/admin/refund-requests/${id}/payout-destination`).set(auth(operator.token));
    expect(ok.status).toBe(200); expect(ok.body.data.destination).toBe(IBAN);
    const audit = await prisma.adminAuditLog.findMany({ where: { action: 'REFUND_PAYOUT_DESTINATION_REVEALED', entityId: id } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(IBAN);
  });

  it('migrates legacy plaintext in place on real MySQL (dry run first, then idempotent apply)', async () => {
    const { migratePayoutDestinations } = await import('@/modules/refund-requests/payout-encryption-migration.js');
    const { payoutCipherFromEnv } = await import('@/common/utils/payout-crypto.js');
    const o = await seedReceived(customer.id);
    const id = (await request(app).post(`/api/orders/${o.id}/refund-requests`).set(auth(customer.token)).send({ items: [{ orderItemId: o.a, quantity: 1 }], reason: 'Broken' })).body.data.id as string;
    await prisma.refundRequest.update({ where: { id }, data: { payoutDestination: IBAN, payoutMask: '•••• 7519', payoutMethod: 'IBAN' } }); // legacy row
    const cipher = payoutCipherFromEnv()!;
    const dry = await migratePayoutDestinations(prisma, cipher, { apply: false });
    expect(dry.find((r) => r.table === 'refund_requests')!.legacyPlaintext).toBeGreaterThanOrEqual(1);
    expect((await prisma.refundRequest.findUniqueOrThrow({ where: { id } })).payoutDestination).toBe(IBAN);
    await migratePayoutDestinations(prisma, cipher, { apply: true });
    expect((await prisma.refundRequest.findUniqueOrThrow({ where: { id } })).payoutDestination).toMatch(/^enc:v1:k1:/);
    const again = await migratePayoutDestinations(prisma, cipher, { apply: true });
    expect(again.every((r) => r.legacyPlaintext === 0 && r.encrypted === 0 && r.failed === 0)).toBe(true);
  });

  it('legacy approval audit on real MySQL: dry run touches nothing; apply backfills only evidence-backed orders and never changes a status', async () => {
    const { auditLegacyErpApprovals } = await import('@/modules/integrations/erp-approval-audit.js');
    const { InventoryRepository } = await import('@/modules/inventory/inventory.repository.js');
    const { InventoryService } = await import('@/modules/inventory/inventory.service.js');
    const withEvidence = await seedConfirmed(customer.id, 'DELIVERY');
    const without = await seedConfirmed(customer.id, 'PICKUP');
    await prisma.erpWebhookEvent.create({ data: { id: generateUuidV7(), eventType: 'order.confirmed', storeId: 'c', sentAt: new Date('2026-12-01T10:00:00Z'), bodyHash: generateUuidV7().replace(/-/g, '').repeat(2).slice(0, 64),
      status: 'FAILED', entityIds: [withEvidence.id], result: { items: [{ id: withEvidence.id, outcome: 'FAILED', reason: 'ORDER_NOT_CONFIRMED_LOCALLY' }] } } });
    const inventory = new InventoryService(new InventoryRepository(prisma));
    const dry = await auditLegacyErpApprovals(prisma, inventory, { apply: false });
    expect(dry.findings.find((f) => f.orderId === withEvidence.id)!.classification).toBe('BACKFILLABLE_RECEIVED_WHILE_PENDING');
    expect(dry.findings.find((f) => f.orderId === without.id)!.classification).toBe('NO_EVIDENCE');
    expect((await prisma.erpOrderSubmission.findUniqueOrThrow({ where: { orderId: withEvidence.id } })).erpConfirmedAt).toBeNull();
    const applied = await auditLegacyErpApprovals(prisma, inventory, { apply: true });
    expect(applied.findings.find((f) => f.orderId === withEvidence.id)!.applied).toBe(true);
    expect((await prisma.erpOrderSubmission.findUniqueOrThrow({ where: { orderId: withEvidence.id } })).erpConfirmedAt).toEqual(new Date('2026-12-01T10:00:00Z'));
    expect((await prisma.erpOrderSubmission.findUniqueOrThrow({ where: { orderId: without.id } })).erpConfirmedAt).toBeNull();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: withEvidence.id } })).status).toBe('CONFIRMED'); // never advanced
    const again = await auditLegacyErpApprovals(prisma, inventory, { apply: true });
    expect(again.applied).toBe(0);
  });
});

/**
 * Order lifecycle races on a REAL MySQL 8 / InnoDB (isolated QA instance only, guarded by vitest.mysql.config.ts): inspection,
 * payout gate, completion decisions, approvals, Logestechs webhook persistence and job claim fencing. Real HTTP + Prisma +
 * independent pooled connections; every external provider is mocked (no network). Synthetic data only.
 */
import { createHmac } from 'node:crypto';

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import { prisma } from '@/database/prisma.js';
import type { InbucoCatalogSource } from '@/modules/erp/inbuco.client.js';
import { JobQueue } from '@/modules/jobs/job-queue.js';

const CONFIG = { notifyKey: 'k', webhookSecret: 's', connectionId: 'conn-1' };
const MARKER = 'SYNTH-QA-SECRET-MARKER-41c2';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const HOUR = 3_600_000;
let seq = 0;

async function seedUser(role: 'CUSTOMER' | 'SUPER_ADMIN') {
  const id = generateUuidV7();
  const n = Math.floor(10000000 + Math.random() * 89999999);
  const phoneE164 = `+2011${n}`;
  await prisma.user.create({ data: { id, fullName: `${role} ${n}`, phoneCountryCode: '+20', phoneNumber: `11${n}`, phoneE164, passwordHash: 'x', role, status: 'ACTIVE' } });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
}

/** Delivered delivery order: A and B, 1 unit and 50.00 each, COD PAID 100.00, received now, window due in `dueInMs`. */
async function seedDelivered(userId: string, dueInMs = 24 * HOUR) {
  const id = generateUuidV7(); const a = generateUuidV7(); const b = generateUuidV7();
  const now = new Date();
  await prisma.order.create({ data: { id, orderNumber: `ORE-LC-${id.slice(-8)}`, userId, status: 'DELIVERED', fulfillmentType: 'DELIVERY', currency: 'SAR',
    subtotalAmount: '100.00', totalAmount: '100.00', customerName: 'QA', customerPhone: '0100', completedAt: now, receivedAt: now,
    autoCompleteDueAt: new Date(now.getTime() + dueInMs),
    items: { create: [
      { id: a, productName: 'A', brandName: 'ORE', sku: 'A1', unitPrice: '50.00', quantity: 1, lineTotal: '50.00' },
      { id: b, productName: 'B', brandName: 'ORE', sku: 'B1', unitPrice: '50.00', quantity: 1, lineTotal: '50.00' }] },
    payments: { create: { id: generateUuidV7(), method: 'CASH_ON_DELIVERY', status: 'PAID', amount: '100.00', currency: 'SAR', paidAt: now } },
    statusHistory: { create: [{ id: generateUuidV7(), fromStatus: 'OUT_FOR_DELIVERY', toStatus: 'DELIVERED' }] } } });
  return { id, a, b };
}

describe('real MySQL: order lifecycle races', () => {
  let app: ReturnType<typeof createApp>;
  let jobs: JobQueue;
  let customer: Awaited<ReturnType<typeof seedUser>>;
  let admin: Awaited<ReturnType<typeof seedUser>>;
  const adm = (method: 'post' | 'patch' | 'get', path: string, body?: object) => request(app)[method](`/api/orders/admin/refund-requests${path}`).set(auth(admin.token)).send(body);
  const ask = (orderId: string, items: unknown[]) => request(app).post(`/api/orders/${orderId}/refund-requests`).set(auth(customer.token))
    .send({ items, reasonCode: 'CHANGE_OF_MIND', reason: 'QA race' });
  const both = (o: { a: string; b: string }, qa: number, qb: number) => [
    { orderItemId: o.a, receivedQuantity: qa, inspectionOutcome: qa ? 'RESELLABLE' : 'NOT_RECEIVED' },
    { orderItemId: o.b, receivedQuantity: qb, inspectionOutcome: qb ? 'OPENED' : 'NOT_RECEIVED' }];
  const approvedRequest = async (o: { id: string; a: string; b: string }) => {
    const id = (await ask(o.id, [{ orderItemId: o.a, quantity: 1 }, { orderItemId: o.b, quantity: 1 }])).body.data.id as string;
    expect((await adm('patch', `/${id}`, { status: 'APPROVED', note: 'QA' })).status).toBe(200);
    return id;
  };

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`;
    jobs = new JobQueue(prisma, { workerId: 'qa-main' });
    app = createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource,
      notificationConfig: CONFIG, jobs });
    customer = await seedUser('CUSTOMER'); admin = await seedUser('SUPER_ADMIN');
  });
  afterAll(async () => { await jobs.whenIdle(); await prisma.$disconnect(); });

  it('10 concurrent conflicting inspections: one effective change, the losers write nothing (no history, no items)', async () => {
    const o = await seedDelivered(customer.id);
    const id = await approvedRequest(o);
    const res = await Promise.all(Array.from({ length: 10 }, (_, i) => adm('post', `/${id}/inspection`, { items: both(o, i % 2, i % 2) })));
    expect(res.filter((r) => r.status === 200)).toHaveLength(1);
    expect(res.filter((r) => r.status !== 200).every((r) => r.status === 409)).toBe(true);
    const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id }, include: { items: true } });
    const winnerUnits = row.items[0]!.receivedQuantity;
    expect(row.items.every((i) => i.receivedQuantity === winnerUnits)).toBe(true);
    expect(row.approvedAmount?.toString()).toBe(winnerUnits ? '100' : '0');
    expect(await prisma.refundRequestHistory.count({ where: { refundRequestId: id } })).toBe(3);
    expect(await prisma.orderStatusHistory.count({ where: { dedupeKey: `after-sales:${id}:INSPECTED` } })).toBe(1);
  });

  it('[A, A] is refused before any write on the real stack', async () => {
    const o = await seedDelivered(customer.id);
    const id = await approvedRequest(o);
    const dup = [{ orderItemId: o.a, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }, { orderItemId: o.a, receivedQuantity: 1, inspectionOutcome: 'RESELLABLE' }];
    expect((await adm('post', `/${id}/inspection`, { items: dup })).status).toBe(422);
    expect((await prisma.refundRequest.findUniqueOrThrow({ where: { id } })).inspectedAt).toBeNull();
  });

  it('a forced failure inside the inspection transaction rolls everything back (InnoDB)', async () => {
    const o = await seedDelivered(customer.id);
    const id = await approvedRequest(o);
    // Occupy the inspection's timeline dedupe key so its last insert violates the unique index.
    await prisma.orderStatusHistory.create({ data: { id: generateUuidV7(), orderId: o.id, toStatus: 'DELIVERED', fromStatus: 'DELIVERED', eventType: 'AFTER_SALES_UPDATED', dedupeKey: `after-sales:${id}:INSPECTED` } });
    // The unique violation surfaces as 409 (conflict mapping) or 500; what matters is the complete rollback below.
    expect([409, 500]).toContain((await adm('post', `/${id}/inspection`, { items: both(o, 1, 1) })).status);
    const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id }, include: { items: true } });
    expect(row.inspectedAt).toBeNull();
    expect(row.items.every((i) => i.receivedQuantity === null)).toBe(true);
    expect(await prisma.refundRequestHistory.count({ where: { refundRequestId: id } })).toBe(2);
  });

  it('inspection racing payouts: no payout starts before the inspection commits; amounts stay within the paid amount', async () => {
    const o = await seedDelivered(customer.id);
    const id = await approvedRequest(o);
    await request(app).put(`/api/orders/${o.id}/refund-requests/${id}/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: 'SA0380000000608010167519' });
    const res = await Promise.all([adm('post', `/${id}/inspection`, { items: both(o, 1, 0) }), ...Array.from({ length: 5 }, () => adm('post', `/${id}/process`, {}))]);
    expect(res[0]!.status).toBe(200);
    const row = await prisma.refundRequest.findUniqueOrThrow({ where: { id } });
    expect(row.approvedAmount?.toString()).toBe('50');
    expect(row.attempts).toBeLessThanOrEqual(1);
    if (row.status === 'PROCESSING') expect(row.inspectedAt).not.toBeNull();
  });

  it('receipt confirmation racing two completion workers: exactly one completion, one history row, one notification', async () => {
    const o = await seedDelivered(customer.id, -1000);
    await jobs.enqueue('ORDER_AUTO_COMPLETE', `order-complete:${o.id}`, { orderId: o.id }, { runAt: new Date(Date.now() - 1000) });
    const w1 = new JobQueue(prisma, { workerId: 'qa-w1' }); const w2 = new JobQueue(prisma, { workerId: 'qa-w1' }); // same worker id on purpose
    for (const q of [w1, w2]) createApp({ config: env, appInfo, prisma, orderIntegration: { async confirm() {}, async ensureShipment() {} }, erpSource: {} as InbucoCatalogSource, notificationConfig: CONFIG, jobs: q });
    await Promise.all([request(app).post(`/api/orders/${o.id}/received`).set(auth(customer.token)), w1.runDue(50), w2.runDue(50)]);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(order.finalizedAt).not.toBeNull();
    expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, eventType: 'ORDER_COMPLETED' } })).toBe(1);
    const notes = await prisma.notification.findMany({ where: { userId: customer.id } });
    expect(notes.filter((n) => (n.data as { orderId?: string; event?: string } | null)?.orderId === o.id && (n.data as { event?: string }).event === 'ORDER_COMPLETED').length).toBeLessThanOrEqual(1);
  });

  it('dispute racing the timeout (20 trials): never completed after an open dispute was committed', async () => {
    for (let i = 0; i < 20; i++) {
      const o = await seedDelivered(customer.id, -1000);
      await jobs.enqueue('ORDER_AUTO_COMPLETE', `order-complete:${o.id}`, { orderId: o.id }, { runAt: new Date(Date.now() - 1000) });
      await Promise.all([ask(o.id, [{ orderItemId: o.a, quantity: 1 }]), jobs.runByDedupeKey(`order-complete:${o.id}`)]);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      const reqRow = await prisma.refundRequest.findFirst({ where: { orderId: o.id } });
      if (order.finalizedAt && reqRow) expect(reqRow.createdAt.getTime()).toBeGreaterThanOrEqual(order.finalizedAt.getTime() - 5);
      expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, eventType: 'ORDER_COMPLETED' } })).toBeLessThanOrEqual(1);
    }
  });

  it('concurrent distinct approval deliveries: one PREPARING row and one shipment job (delivery only)', async () => {
    const id = generateUuidV7();
    await prisma.order.create({ data: { id, orderNumber: `ORE-AP-${id.slice(-8)}`, userId: customer.id, status: 'CONFIRMED', fulfillmentType: 'DELIVERY', currency: 'SAR',
      subtotalAmount: '100.00', totalAmount: '105.00', customerName: 'QA', customerPhone: '0100',
      items: { create: [{ id: generateUuidV7(), productName: 'S', brandName: 'ORE', sku: 'S1', unitPrice: '100.00', quantity: 1, lineTotal: '100.00' }] },
      payments: { create: { id: generateUuidV7(), method: 'CASH_ON_DELIVERY', status: 'PENDING', amount: '105.00', currency: 'SAR' } },
      erpSubmission: { create: { status: 'SUCCEEDED', attempts: 1, acceptedAt: new Date() } } } });
    const order = await prisma.order.findUniqueOrThrow({ where: { id } });
    const send = () => {
      const raw = JSON.stringify({ event: 'order.confirmed', storeId: CONFIG.connectionId, sentAt: new Date(Date.UTC(2026, 11, 27, 10, 0, 0) + seq++ * 1000).toISOString(), data: [{ orderId: id, orderNumber: order.orderNumber }] });
      return request(app).post('/api/integrations/inbuco/notifications').set({ 'content-type': 'application/json', 'x-webhook-event': 'order.confirmed', 'x-api-key': CONFIG.notifyKey,
        'x-signature': createHmac('sha256', CONFIG.webhookSecret).update(raw).digest('hex') }).send(raw);
    };
    await Promise.all(Array.from({ length: 6 }, send));
    await jobs.whenIdle();
    expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe('PREPARING');
    expect(await prisma.orderStatusHistory.count({ where: { orderId: id, toStatus: 'PREPARING', eventType: 'STATUS_CHANGED' } })).toBe(1);
    expect(await prisma.backgroundJob.count({ where: { dedupeKey: `shipment-create:${id}` } })).toBe(1);
  });

  it('Logestechs webhook: parallel identical deliveries persist once; a custom body credential never reaches storage', async () => {
    Object.assign(process.env, { LOGESTECHS_WEBHOOK_ENABLED: 'true', LOGESTECHS_WEBHOOK_TOKEN: MARKER, LOGESTECHS_WEBHOOK_TOKEN_FIELD: 'customProof' });
    delete process.env.LOGESTECHS_WEBHOOK_TOKEN_HEADER;
    try {
      const body = JSON.stringify({ barcode: `QA-${generateUuidV7()}`, customProof: MARKER, extra: { note: `contains ${MARKER}` } });
      const res = await Promise.all(Array.from({ length: 8 }, () => request(app).post('/api/v1/integrations/logestechs/webhook').set('content-type', 'application/json').send(body)));
      expect(res.every((r) => r.status === 200)).toBe(true);
      await jobs.whenIdle();
      const rows = await prisma.logestechsWebhookEvent.findMany({ where: { identifiers: { path: '$.barcode', equals: JSON.parse(body).barcode } } });
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(MARKER);
      expect(JSON.stringify(await prisma.backgroundJob.findMany({ where: { dedupeKey: `logestechs-webhook:${rows[0]!.id}` } }))).not.toContain(MARKER);
      const list = await request(app).get('/api/orders/admin/logestechs/webhook-events').set(auth(admin.token));
      expect(JSON.stringify(list.body)).not.toContain(MARKER);
    } finally {
      for (const key of ['LOGESTECHS_WEBHOOK_ENABLED', 'LOGESTECHS_WEBHOOK_TOKEN', 'LOGESTECHS_WEBHOOK_TOKEN_FIELD']) delete process.env[key];
    }
  });

  it('job fencing on InnoDB: a stale attempt cannot overwrite the attempt that reclaimed its expired lease (same worker id)', async () => {
    const type = `QA_FENCE_${generateUuidV7().slice(-6)}`;
    const t0 = new Date();
    const first = new JobQueue(prisma, { workerId: 'qa-same', leaseMs: 500, now: () => t0 });
    const second = new JobQueue(prisma, { workerId: 'qa-same', leaseMs: 60_000, now: () => new Date(t0.getTime() + 1000) });
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    first.register(type, async () => { await blocked; return { kind: 'done', result: { by: 1 } }; });
    second.register(type, async () => ({ kind: 'done', result: { by: 2 } }));
    const { id } = await first.enqueue(type, `qa-fence:${type}`, {}, { runAt: new Date(t0.getTime() - 1) });
    const attempt1 = first.runDue(5, t0);
    await new Promise((r) => setTimeout(r, 50));
    await second.runDue(5, new Date(t0.getTime() + 1000));
    release(); await attempt1;
    expect(await prisma.backgroundJob.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'SUCCEEDED', attempts: 2, result: { by: 2 } });
  });

  it('lease recovery after a crashed worker: an expired PROCESSING job is reclaimed and completed once', async () => {
    const type = `QA_LEASE_${generateUuidV7().slice(-6)}`;
    const queue = new JobQueue(prisma, { workerId: 'qa-recover' });
    let runs = 0;
    queue.register(type, async () => { runs += 1; });
    const { id } = await queue.enqueue(type, `qa-lease:${type}`, {});
    await prisma.backgroundJob.update({ where: { id }, data: { status: 'PROCESSING', attempts: 1, lockedBy: 'dead#x', lockedUntil: new Date(Date.now() - 1000) } });
    await queue.runDue(10); await queue.runDue(10);
    expect(runs).toBe(1);
    expect(await prisma.backgroundJob.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'SUCCEEDED', attempts: 2 });
  });
});

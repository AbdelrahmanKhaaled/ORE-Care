/**
 * Payout destination (IBAN / e-wallet) protection: encrypted at rest, masked everywhere, revealed only to explicitly authorized
 * payout operators with a mandatory audit row, tamper evident, legacy plaintext compatible, fail closed without a key.
 */
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { PayoutCipher, payoutAad } from '@/common/utils/payout-crypto.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { migratePayoutDestinations } from '@/modules/refund-requests/payout-encryption-migration.js';

import { createInMemoryOrdersPrisma, type MockPrisma, seedUser } from './orders.test-helpers.js';

const IBAN = 'SA0380000000608010167519';
const KEYS = process.env.PAYOUT_ENCRYPTION_KEYS!;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const cipher = () => new PayoutCipher([{ id: 'k1', key: Buffer.alloc(32, 7) }]);

describe('Payout destination security', () => {
  let app: ReturnType<typeof createApp>;
  let db: MockPrisma;
  let customer: { id: string; token: string };
  let superAdmin: { id: string; token: string };
  let operator: { id: string; token: string }; // ADMIN with REFUNDS_REVEAL_PAYOUT
  let plainAdmin: { id: string; token: string }; // ADMIN with every order permission EXCEPT reveal
  let orderId: string;
  let requestId: string;
  const reveal = (id: string, token: string) => request(app).get(`/api/orders/admin/refund-requests/${id}/payout-destination`).set(auth(token));
  const row = () => db.state.refundRequests.find((r) => r.id === requestId)!;

  afterEach(() => { process.env.PAYOUT_ENCRYPTION_KEYS = KEYS; });

  beforeEach(async () => {
    process.env.PAYOUT_ENCRYPTION_KEYS = KEYS;
    db = createInMemoryOrdersPrisma();
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
    customer = seedUser(db, 'CUSTOMER'); superAdmin = seedUser(db, 'SUPER_ADMIN');
    operator = seedUser(db, 'ADMIN'); plainAdmin = seedUser(db, 'ADMIN');
    db.grants.push({ userId: operator.id, code: 'REFUNDS_REVEAL_PAYOUT' }, { userId: plainAdmin.id, code: 'ORDERS_VIEW' }, { userId: plainAdmin.id, code: 'ORDERS_UPDATE_STATUS' });
    orderId = generateUuidV7();
    const item = generateUuidV7(); const now = new Date();
    db.state.orders.push({ id: orderId, orderNumber: 'ORE-SEC-1', userId: customer.id, status: 'DELIVERED', fulfillmentType: 'DELIVERY', currency: 'SAR', subtotalAmount: '100.00',
      discountAmount: '0.00', loyaltyDiscountAmount: '0.00', totalAmount: '100.00', completedAt: now, placedAt: now, createdAt: now, customerName: 'Sarah' });
    db.state.orderItems.push({ id: item, orderId, productId: generateUuidV7(), productName: 'Serum', brandName: 'ORE', sku: 'S', unitPrice: '100.00', quantity: 1, lineTotal: '100.00' });
    db.state.payments.push({ id: generateUuidV7(), orderId, method: 'CASH_ON_DELIVERY', status: 'PAID', amount: '100.00', createdAt: now });
    const created = await request(app).post(`/api/orders/${orderId}/refund-requests`).set(auth(customer.token)).send({ items: [{ orderItemId: item, quantity: 1 }], reason: 'Broken on arrival' });
    requestId = created.body.data.id;
    await request(app).patch(`/api/orders/admin/refund-requests/${requestId}`).set(auth(superAdmin.token)).send({ status: 'APPROVED' });
  });

  const saveDestination = () => request(app).put(`/api/orders/${orderId}/refund-requests/${requestId}/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: IBAN });

  it('stores only ciphertext bound to the row, and every API response stays masked', async () => {
    const saved = await saveDestination();
    expect(saved.status).toBe(200);
    expect(saved.body.data.payoutMask).toBe('•••• 7519');
    expect(row().payoutDestination).toMatch(/^enc:v1:k1:/);
    expect(row().payoutDestination).not.toContain(IBAN);
    expect(cipher().decrypt(row().payoutDestination, payoutAad('refund_requests', requestId))).toBe(IBAN);
    for (const res of [saved, await request(app).get(`/api/orders/${orderId}/refund-requests`).set(auth(customer.token)), await request(app).get(`/api/orders/admin/refund-requests/${requestId}`).set(auth(superAdmin.token)), await request(app).get('/api/orders/admin/refund-requests').set(auth(superAdmin.token))]) {
      expect(JSON.stringify(res.body)).not.toContain(IBAN);
      expect(JSON.stringify(res.body)).not.toContain('enc:v1');
    }
    expect(JSON.stringify(db.state.notifications)).not.toContain(IBAN);
  });

  it('fails closed without a configured key: nothing is stored, 503 PAYOUT_ENCRYPTION_NOT_CONFIGURED', async () => {
    process.env.PAYOUT_ENCRYPTION_KEYS = '';
    const res = await saveDestination();
    expect(res.status).toBe(503);
    expect(res.body.error.details.reason).toBe('PAYOUT_ENCRYPTION_NOT_CONFIGURED');
    expect(row().payoutDestination ?? null).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain(IBAN);
  });

  describe('reveal (decryption) is restricted and audited', () => {
    beforeEach(async () => { await saveDestination(); });

    it('is refused for customers, for admins without REFUNDS_REVEAL_PAYOUT and for anonymous callers — and nothing is audited as revealed', async () => {
      expect((await reveal(requestId, customer.token)).status).toBe(403);
      expect((await reveal(requestId, plainAdmin.token)).status).toBe(403);
      expect((await request(app).get(`/api/orders/admin/refund-requests/${requestId}/payout-destination`)).status).toBe(401);
      expect(db.auditLogs.filter((l) => l.action === 'REFUND_PAYOUT_DESTINATION_REVEALED')).toHaveLength(0);
    });

    it('is allowed for the explicit permission and SUPER_ADMIN, returns no-store plaintext, and writes an audit row first without the value', async () => {
      for (const who of [operator, superAdmin]) {
        const res = await reveal(requestId, who.token);
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body.data).toEqual({ payoutMethod: 'IBAN', destination: IBAN, payoutMask: '•••• 7519' });
      }
      const audits = db.auditLogs.filter((l) => l.action === 'REFUND_PAYOUT_DESTINATION_REVEALED');
      expect(audits).toHaveLength(2);
      expect(audits[0]).toMatchObject({ entityType: 'RefundRequest', entityId: requestId, module: 'ORDERS', admin: { connect: { id: operator.id } } });
      expect(JSON.stringify(db.auditLogs)).not.toContain(IBAN);
    });

    it('does not disclose anything when the mandatory audit write fails', async () => {
      db.auditControl.fail = true;
      const res = await reveal(requestId, operator.token);
      db.auditControl.fail = false;
      expect(res.status).toBe(503);
      expect(JSON.stringify(res.body)).not.toContain(IBAN);
    });

    it('is only possible while a payout can still be made (never for a rejected request or after the value was cleared)', async () => {
      row().status = 'REFUNDED'; row().payoutDestination = null;
      expect((await reveal(requestId, operator.token)).status).toBe(409);
      row().status = 'REJECTED';
      expect((await reveal(requestId, operator.token)).status).toBe(409);
      expect((await reveal(generateUuidV7(), operator.token)).status).toBe(404);
    });

    it('detects a tampered or moved ciphertext with a generic 500 that leaks nothing, and fails closed without the key', async () => {
      const original = row().payoutDestination as string;
      row().payoutDestination = original.slice(0, -3) + (original.endsWith('AAA') ? 'BBB' : 'AAA');
      const tampered = await reveal(requestId, operator.token);
      expect(tampered.status).toBe(500);
      expect(tampered.body.error.details.reason).toBe('PAYOUT_DECRYPTION_FAILED');
      expect(JSON.stringify(tampered.body)).not.toContain(IBAN);
      row().payoutDestination = cipher().encrypt(IBAN, payoutAad('refund_requests', 'another-row')); // valid ciphertext of another row
      expect((await reveal(requestId, operator.token)).status).toBe(500);
      row().payoutDestination = original;
      process.env.PAYOUT_ENCRYPTION_KEYS = '';
      expect((await reveal(requestId, operator.token)).status).toBe(503);
    });

    it('still reveals a legacy plaintext destination (until it is migrated)', async () => {
      row().payoutDestination = IBAN;
      expect((await reveal(requestId, operator.token)).body.data.destination).toBe(IBAN);
    });
  });

  describe('refunds of returns / cancellations use the same protection', () => {
    let refundId: string;
    beforeEach(() => {
      refundId = generateUuidV7();
      db.state.refunds.push({ id: refundId, orderId, source: 'RETURN', returnRequestId: null, paymentId: null, method: 'CASH_ON_DELIVERY', amount: '100.00', currency: 'SAR',
        status: 'AWAITING_PAYOUT_DETAILS', reason: 'Return', payoutMethod: null, payoutDestination: null, payoutMask: null, provider: null, providerReference: null,
        payoutReference: null, attempts: 0, lastError: null, requestedBy: null, processedBy: null, processedAt: null, createdAt: new Date(), updatedAt: new Date() });
    });

    it('encrypts on save, stays masked, and is revealed only to authorized operators with an audit row', async () => {
      const saved = await request(app).put(`/api/orders/${orderId}/refund/payout`).set(auth(customer.token)).send({ payoutMethod: 'IBAN', destination: IBAN });
      expect(saved.status).toBe(200);
      const stored = db.state.refunds[0]!.payoutDestination as string;
      expect(stored).toMatch(/^enc:v1:k1:/);
      expect(cipher().decrypt(stored, payoutAad('refunds', refundId))).toBe(IBAN);
      expect(JSON.stringify((await request(app).get(`/api/orders/admin/refunds/${refundId}`).set(auth(superAdmin.token))).body)).not.toContain(IBAN);

      const get = (token: string) => request(app).get(`/api/orders/admin/refunds/${refundId}/payout-destination`).set(auth(token));
      expect((await get(plainAdmin.token)).status).toBe(403);
      expect((await get(customer.token)).status).toBe(403);
      const ok = await get(operator.token);
      expect(ok.status).toBe(200);
      expect(ok.body.data.destination).toBe(IBAN);
      expect(db.auditLogs.filter((l) => l.action === 'REFUND_PAYOUT_DESTINATION_REVEALED' && l.entityType === 'Refund')).toHaveLength(1);
      expect(JSON.stringify(db.auditLogs)).not.toContain(IBAN);
    });
  });

  describe('migration of legacy plaintext', () => {
    it('dry run reports counters only; apply encrypts once (idempotent); rotation re-encrypts with the new active key; no value is ever returned', async () => {
      await saveDestination(); // encrypted already
      const legacyId = generateUuidV7();
      db.state.refundRequests.push({ ...row(), id: legacyId, payoutDestination: IBAN });
      db.state.refunds.push({ id: generateUuidV7(), orderId, payoutDestination: 'EWALLET-0599999999', status: 'PENDING' });
      const prisma = db as unknown as PrismaClient;

      const dry = await migratePayoutDestinations(prisma, cipher(), { apply: false });
      expect(dry.find((r) => r.table === 'refund_requests')).toMatchObject({ withDestination: 2, alreadyEncrypted: 1, legacyPlaintext: 1, encrypted: 0 });
      expect(db.state.refundRequests.find((r) => r.id === legacyId)!.payoutDestination).toBe(IBAN); // untouched
      expect(JSON.stringify(dry)).not.toContain(IBAN);

      const applied = await migratePayoutDestinations(prisma, cipher(), { apply: true });
      expect(applied.find((r) => r.table === 'refund_requests')).toMatchObject({ encrypted: 1, failed: 0 });
      expect(applied.find((r) => r.table === 'refunds')).toMatchObject({ legacyPlaintext: 1, encrypted: 1 });
      const migrated = db.state.refundRequests.find((r) => r.id === legacyId)!.payoutDestination as string;
      expect(cipher().decrypt(migrated, payoutAad('refund_requests', legacyId))).toBe(IBAN);
      const again = await migratePayoutDestinations(prisma, cipher(), { apply: true });
      expect(again.every((r) => r.encrypted === 0 && r.legacyPlaintext === 0)).toBe(true);

      const rotated = new PayoutCipher([{ id: 'k2', key: Buffer.alloc(32, 9) }, { id: 'k1', key: Buffer.alloc(32, 7) }]);
      const noRotate = await migratePayoutDestinations(prisma, rotated, { apply: true });
      expect(noRotate.find((r) => r.table === 'refund_requests')).toMatchObject({ otherKey: 2, rotated: 0 });
      const rot = await migratePayoutDestinations(prisma, rotated, { apply: true, rotate: true });
      expect(rot.find((r) => r.table === 'refund_requests')).toMatchObject({ rotated: 2, failed: 0 });
      expect(PayoutCipher.keyIdOf(db.state.refundRequests.find((r) => r.id === legacyId)!.payoutDestination as string)).toBe('k2');
      expect(rotated.decrypt(db.state.refundRequests.find((r) => r.id === legacyId)!.payoutDestination as string, payoutAad('refund_requests', legacyId))).toBe(IBAN);
    });
  });
});

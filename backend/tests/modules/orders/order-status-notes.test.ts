/**
 * Customer-facing admin notes across EVERY order status transition (delivery and pickup): persisted with the transition,
 * delivered in the notification (stored text + machine-readable data), returned per status in the tracking history, never
 * overwritten, empty notes handled, internal/system text never exposed, repeated requests create nothing twice.
 */
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { buildOrderStatusNotification } from '@/modules/orders/orders.notifications.js';
import { renderNotificationTemplate } from '@/modules/notifications/notification-templates.js';

import { addToCart, approveInErp, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

describe('Order status notes, notifications and tracking history', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let productId: string;
  let branchId: string;
  let addressId: string;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const notificationsOf = (orderId: string) => db.state.notifications.filter((n) => n.data?.orderId === orderId);
  const historyOf = (orderId: string) => db.state.statusHistory.filter((h) => h.orderId === orderId);
  const adminStatus = (id: string, status: string, note?: string) =>
    request(app).patch(`/api/admin/orders/${id}/status`).set(auth(admin.token)).send({ status, ...(note !== undefined && { note }) });
  const tracking = async (id: string) => (await request(app).get(`/api/orders/${id}`).set(auth(customer.token))).body.data;

  const place = async (kind: 'DELIVERY' | 'PICKUP'): Promise<string> => {
    addToCart(db, customer.id, productId, 1);
    const res = await request(app).post('/api/orders').set(auth(customer.token))
      .send(kind === 'PICKUP' ? { fulfillmentType: 'PICKUP' } : { addressId });
    expect(res.status).toBe(201);
    if (kind === 'PICKUP') expect((await request(app).put(`/api/orders/${res.body.data.id}/pickup`).set(auth(admin.token)).send({ branchId })).status).toBe(200);
    return res.body.data.id as string;
  };

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '100.00', stock: 20 });
    addressId = seedAddress(db, customer.id);
    branchId = generateUuidV7();
    db.state.branches.push({ id: branchId, name: 'Nasr City', addressLine: '12 Abbas El Akkad St', isActive: true, deletedAt: null, erpExternalId: 'inbuco-1' });
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
  });

  const FLOWS = {
    DELIVERY: ['PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'],
    PICKUP: ['PREPARING', 'READY_FOR_PICKUP', 'PICKED_UP'],
  } as const;

  describe.each(['DELIVERY', 'PICKUP'] as const)('%s lifecycle', (kind) => {
    it('stores each note with its own transition, notifies with it and returns it per status in order', async () => {
      const id = await place(kind);
      const confirm = await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).send({ note: 'Confirmed: thank you!' });
      expect(confirm.status).toBe(200);
      approveInErp(db, id);
      const notes: Record<string, string> = { CONFIRMED: 'Confirmed: thank you!' };
      for (const status of FLOWS[kind]) {
        notes[status] = `Note for ${status}`;
        const res = await adminStatus(id, status, notes[status]);
        expect(res.status).toBe(200);
      }

      const order = await tracking(id);
      const byStatus = Object.fromEntries(order.statusHistory.map((h: { toStatus: string; note: string | null }) => [h.toStatus, h.note]));
      expect(byStatus).toEqual({ PENDING: null, ...notes }); // every entry keeps its own note: earlier notes are never overwritten
      expect(order.statusHistory.every((h: { createdAt: string }) => typeof h.createdAt === 'string')).toBe(true);

      for (const [status, note] of Object.entries(notes)) {
        const notification = notificationsOf(id).find((n) => n.data.status === status)!;
        expect(notification, status).toBeDefined();
        expect(notification.body).toContain(`Note from ORE Care: ${note}`);
        expect(notification.data).toMatchObject({ status, note });
      }
      // PENDING had no note: no note text at all.
      const created = notificationsOf(id).find((n) => n.data.status === 'PENDING')!;
      expect(created.body).not.toContain('Note from ORE Care');
      expect(created.data).not.toHaveProperty('note');
    });

    it('handles an absent, blank or whitespace-only note gracefully', async () => {
      const id = await place(kind);
      await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).expect(200); // no body at all
      approveInErp(db, id);
      expect((await adminStatus(id, FLOWS[kind][0])).status).toBe(200); // no note
      expect((await adminStatus(id, FLOWS[kind][1], '   ')).status).toBe(422); // blank is refused by validation, not stored
      expect((await adminStatus(id, FLOWS[kind][1])).status).toBe(200);
      const history = (await tracking(id)).statusHistory;
      expect(history.every((h: { note: string | null }) => h.note === null)).toBe(true);
      for (const n of notificationsOf(id)) expect(n.body).not.toContain('Note from ORE Care');
    });

    it('a repeated request is refused and creates no second history row or notification', async () => {
      const id = await place(kind);
      await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).send({ note: 'first' }).expect(200);
      approveInErp(db, id);
      expect((await adminStatus(id, 'PREPARING', 'Packing')).status).toBe(200);
      const history = historyOf(id).length;
      const notifications = notificationsOf(id).length;
      const again = await adminStatus(id, 'PREPARING', 'Packing again');
      expect(again.status).toBe(409);
      const confirmAgain = await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).send({ note: 'second' });
      expect(confirmAgain.status).toBe(409);
      expect(historyOf(id)).toHaveLength(history);
      expect(notificationsOf(id)).toHaveLength(notifications);
      expect(historyOf(id).find((h) => h.toStatus === 'PREPARING')!.note).toBe('Packing'); // not overwritten
      expect(historyOf(id).find((h) => h.toStatus === 'CONFIRMED')!.note).toBe('first');
    });
  });

  it('delivers the note in Arabic as well, and the template appends nothing for an empty note', () => {
    const order = { id: 'o1', orderNumber: 'ORE-1', userId: 'u1' };
    const withNote = buildOrderStatusNotification(order, 'PREPARING' as never, '  Packing\r\n\n\n\n  now   please  ')!;
    expect(withNote.template).toMatchObject({ key: 'ORDER_PREPARING', params: { note: 'Packing\n\nnow please' } }); // line breaks kept (max one blank line)
    expect(renderNotificationTemplate(withNote.template!, 'ar').body).toBe('تم تأكيد طلبك رقم ORE-1 وجارٍ تجهيزه. ملاحظة من ORE Care: Packing\n\nnow please');
    expect(renderNotificationTemplate(withNote.template!, 'en').body).toBe('Your order ORE-1 has been confirmed and is being prepared. Note from ORE Care: Packing\n\nnow please');
    const blank = buildOrderStatusNotification(order, 'PREPARING' as never, '   ')!;
    expect(blank.template!.params).not.toHaveProperty('note');
    expect(renderNotificationTemplate(blank.template!, 'en').body).toBe('Your order ORE-1 has been confirmed and is being prepared.');
    expect(buildOrderStatusNotification(order, 'PREPARING' as never)!.data).not.toHaveProperty('note');
  });

  describe('cancellation', () => {
    it('an administrator cancellation note is stored, notified and shown; a default reason is not echoed as a note', async () => {
      const id = await place('DELIVERY');
      const res = await request(app).patch(`/api/admin/orders/${id}/status`).set(auth(admin.token)).send({ status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST', note: 'Customer unreachable' });
      expect(res.status).toBe(200);
      const cancelled = notificationsOf(id).find((n) => n.data.status === 'CANCELLED')!;
      expect(cancelled.body).toContain('Note from ORE Care: Customer unreachable');
      expect((await tracking(id)).statusHistory.at(-1)).toMatchObject({ toStatus: 'CANCELLED', note: 'Customer unreachable' });

      const other = await place('PICKUP');
      expect((await request(app).patch(`/api/admin/orders/${other}/status`).set(auth(admin.token)).send({ status: 'CANCELLED', reasonCode: 'CUSTOMER_REQUEST' })).status).toBe(200);
      expect(notificationsOf(other).find((n) => n.data.status === 'CANCELLED')!.body).not.toContain('Note from ORE Care');
      expect((await tracking(other)).statusHistory.at(-1).note).toBeNull();
    });

    it('a customer cancellation keeps their own reason in the timeline but does not turn it into an ORE CARE note', async () => {
      const id = await place('DELIVERY');
      expect((await request(app).post(`/api/orders/${id}/cancel`).set(auth(customer.token)).send({ reason: 'Changed my mind' })).status).toBe(200);
      expect((await tracking(id)).statusHistory.at(-1)).toMatchObject({ toStatus: 'CANCELLED', note: 'Changed my mind' });
      expect(notificationsOf(id).find((n) => n.data.status === 'CANCELLED')!.body).not.toContain('Note from ORE Care');
    });
  });

  describe('internal and system text stays internal', () => {
    it('a customer receipt confirmation and a provider delivery store an internal note and expose none', async () => {
      const id = await place('DELIVERY');
      await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).expect(200);
      approveInErp(db, id);
      await adminStatus(id, 'PREPARING');
      await adminStatus(id, 'OUT_FOR_DELIVERY', 'Courier on the way');
      expect((await request(app).post(`/api/orders/${id}/received`).set(auth(customer.token))).status).toBe(200);

      const delivered = historyOf(id).find((h) => h.toStatus === 'DELIVERED')!;
      expect(delivered).toMatchObject({ note: null, internalNote: 'Customer confirmed receipt' });
      const body = JSON.stringify(await tracking(id));
      expect(body).not.toContain('Customer confirmed receipt');
      expect(body).not.toContain('internalNote');
      expect(JSON.stringify(notificationsOf(id))).not.toContain('Customer confirmed receipt');
      expect(JSON.stringify(notificationsOf(id))).toContain('Courier on the way');
    });

    it('an INBUCO cancellation reason is kept as an internal note only', async () => {
      const id = await place('PICKUP');
      db.state.erpSubmissions.push({ orderId: id, status: 'SUCCEEDED', attempts: 1 });
      await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token)).expect(200);
      const service = (await import('@/modules/orders/orders.module.js')).createOrdersModule({ database: db as unknown as PrismaClient, integration: { async confirm() {}, async ensureShipment() {} } }).service;
      await service.applyErpCancellation({ orderId: id, reason: 'warehouse fire' });
      const cancelled = historyOf(id).find((h) => h.toStatus === 'CANCELLED')!;
      expect(cancelled.note).toBeNull();
      expect(cancelled.internalNote).toContain('warehouse fire');
      expect(JSON.stringify((await tracking(id)).statusHistory)).not.toContain('warehouse fire');
    });
  });

  it('hides legacy system notes written before internal notes existed, but keeps human notes', async () => {
    const id = await place('DELIVERY');
    const now = new Date();
    for (const [i, note] of ['Confirmed by INBUCO', 'Customer confirmed receipt', 'Delivered (Logestechs: DELIVERED_TO_RECIPIENT)', 'Cancelled by INBUCO: out of stock', 'Courier will call you'].entries()) {
      db.state.statusHistory.push({ id: generateUuidV7(), orderId: id, fromStatus: 'PENDING', toStatus: 'CONFIRMED', note, createdAt: new Date(now.getTime() + 1000 * (i + 1)) });
    }
    const notes = (await tracking(id)).statusHistory.map((h: { note: string | null }) => h.note);
    expect(notes.slice(-5)).toEqual([null, null, null, null, 'Courier will call you']);
  });
});

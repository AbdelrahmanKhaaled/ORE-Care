/** Pickup branch address in order responses: reused from the branch data, backward compatible, never fabricated. */
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '@/app.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

import { addToCart, createInMemoryOrdersPrisma, seedAddress, seedProduct, seedUser } from './orders.test-helpers.js';

describe('Pickup branch address', () => {
  let db: ReturnType<typeof createInMemoryOrdersPrisma>;
  let app: ReturnType<typeof createApp>;
  let customer: ReturnType<typeof seedUser>;
  let admin: ReturnType<typeof seedUser>;
  let productId: string;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const branch = (over: Record<string, unknown> = {}) => {
    const row = { id: generateUuidV7(), name: 'Nasr City', addressLine: '12 Abbas El Akkad St', district: 'Nasr City', city: 'Cairo', phone: '0100000000',
      isActive: true, deletedAt: null, erpExternalId: `inbuco-${db.state.branches.length}`, ...over };
    db.state.branches.push(row);
    return row;
  };
  const pickupOrder = async (branchId: string) => {
    addToCart(db, customer.id, productId, 1);
    const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ fulfillmentType: 'PICKUP' });
    const id = placed.body.data.id as string;
    expect((await request(app).put(`/api/orders/${id}/pickup`).set(auth(admin.token)).send({ branchId })).status).toBe(200);
    return id;
  };
  const detail = async (id: string, token = customer.token) => (await request(app).get(`/api/orders/${id}`).set(auth(token))).body.data;

  beforeEach(() => {
    db = createInMemoryOrdersPrisma();
    customer = seedUser(db, 'CUSTOMER'); admin = seedUser(db, 'SUPER_ADMIN');
    productId = seedProduct(db, { price: '40.00', stock: 10 });
    app = createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient, orderIntegration: { async confirm() {}, async ensureShipment() {} } });
  });

  it('returns the branch address in the order details for the customer and the admin, with the existing fields unchanged', async () => {
    const b = branch();
    const id = await pickupOrder(b.id);
    for (const token of [customer.token, admin.token]) {
      const { pickup } = await detail(id, token);
      expect(pickup).toMatchObject({
        branchId: b.id, branchName: 'Nasr City', branchAddress: '12 Abbas El Akkad St', pickupCode: expect.any(String),
        branch: { id: b.id, name: 'Nasr City', address: '12 Abbas El Akkad St', fullAddress: '12 Abbas El Akkad St, Nasr City, Cairo', district: 'Nasr City', city: 'Cairo', phone: '0100000000' },
      });
      expect(pickup).toHaveProperty('estimatedReadyAt');
    }
  });

  it('is part of the status-change responses and of the confirmation notification', async () => {
    const b = branch();
    const id = await pickupOrder(b.id);
    const confirmed = await request(app).patch(`/api/orders/${id}/confirm`).set(auth(admin.token));
    expect(confirmed.body.data.pickup.branchAddress).toBe('12 Abbas El Akkad St');
    const notification = db.state.notifications.find((n) => n.data?.status === 'CONFIRMED')!;
    expect(notification.body).toContain('12 Abbas El Akkad St');
    expect(notification.data.pickup).toMatchObject({ branchName: 'Nasr City', branchAddress: '12 Abbas El Akkad St' });
  });

  it('is part of the admin pickup-branch list', async () => {
    branch();
    const res = await request(app).get('/api/orders/admin/pickup-branches').set(auth(admin.token));
    expect(res.body.data[0]).toMatchObject({ name: 'Nasr City', addressLine: '12 Abbas El Akkad St' });
  });

  it('falls back to the live branch address when the stored snapshot is empty', async () => {
    const b = branch({ addressLine: null });
    const id = await pickupOrder(b.id);
    expect((await detail(id)).pickup.branchAddress).toBe('');
    b.addressLine = '5 New Street'; // the INBUCO synchronisation filled the address in later
    const { pickup } = await detail(id);
    expect(pickup.branchAddress).toBe('5 New Street');
    expect(pickup.branch.address).toBe('5 New Street');
  });

  it('does not fabricate anything for a branch without an address', async () => {
    const b = branch({ addressLine: null, district: null, city: null, phone: null });
    const id = await pickupOrder(b.id);
    const { pickup } = await detail(id);
    expect(pickup.branchAddress).toBe('');
    expect(pickup.branch).toEqual({ id: b.id, name: 'Nasr City', address: null, fullAddress: null, district: null, city: null, phone: null });
  });

  it('delivery orders have no pickup block', async () => {
    addToCart(db, customer.id, productId, 1);
    const placed = await request(app).post('/api/orders').set(auth(customer.token)).send({ addressId: seedAddress(db, customer.id) });
    expect(placed.status).toBe(201);
    expect((await detail(placed.body.data.id)).pickup).toBeNull();
  });
});

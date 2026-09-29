import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { generateUuidV7 } from '@/common/utils/uuid.js';

import { bearer, buildFullApp, createPrismaStub, grantAllAdminPermissions, makeUser, registerUsers, type PrismaStub } from './admin.test-helpers.js';

describe('Admin Module – analytics', () => {
  let app: Express;
  let db: PrismaStub;
  let admin: ReturnType<typeof makeUser>;

  const [serum, toner, mask] = [generateUuidV7(), generateUuidV7(), generateUuidV7()];
  const [serums, cleansers] = [generateUuidV7(), generateUuidV7()];
  const [acne, dryness] = [generateUuidV7(), generateUuidV7()];
  const oily = generateUuidV7();

  const getAnalytics = (query = '') => request(app).get(`/api/admin/analytics${query}`).set(bearer(admin.token));

  beforeEach(() => {
    db = createPrismaStub();
    admin = makeUser('ADMIN');
    registerUsers(db, [admin.user]);
    grantAllAdminPermissions(db);

    db.order!.aggregate!.mockResolvedValue({ _count: { _all: 4 }, _sum: { totalAmount: '1000.00' } });
    db.order!.groupBy!.mockImplementation(async ({ by }: { by: string[] }) =>
      by[0] === 'status'
        ? [
            { status: 'DELIVERED', _count: { _all: 3 } },
            { status: 'PICKED_UP', _count: { _all: 1 } },
            { status: 'CANCELLED', _count: { _all: 2 } },
          ]
        : [
            { userId: 'u1', _count: { _all: 3 } },
            { userId: 'u2', _count: { _all: 1 } },
            { userId: 'u3', _count: { _all: 2 } },
          ],
    );
    db.orderItem!.aggregate!.mockResolvedValue({ _sum: { quantity: 9 } });
    db.orderItem!.groupBy!.mockResolvedValue([
      { productId: toner, _sum: { quantity: 3, lineTotal: '450.00' } },
      { productId: serum, _sum: { quantity: 5, lineTotal: '500.00' } },
      { productId: mask, _sum: { quantity: 1, lineTotal: '50.00' } },
    ]);
    db.product!.findMany!.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      [
        { id: serum, name: 'Serum' },
        { id: toner, name: 'Toner' },
        { id: mask, name: 'Mask' },
      ].filter((p) => where.id.in.includes(p.id)),
    );
    db.productCategory!.findMany!.mockResolvedValue([
      { productId: serum, category: { id: serums, name: 'Serums' } },
      { productId: toner, category: { id: serums, name: 'Serums' } },
      { productId: toner, category: { id: cleansers, name: 'Cleansers' } },
      { productId: mask, category: { id: cleansers, name: 'Cleansers' } },
    ]);
    db.user!.groupBy!.mockResolvedValue([
      { status: 'ACTIVE', _count: { _all: 8 } },
      { status: 'SUSPENDED', _count: { _all: 2 } },
    ]);
    db.user!.count!.mockResolvedValue(3);
    db.skinProfile!.count!.mockResolvedValue(6);
    db.questionnaireResponseConcern!.groupBy!.mockResolvedValue([
      { skinConcernId: acne, _count: { _all: 4 } },
      { skinConcernId: dryness, _count: { _all: 5 } },
    ]);
    db.skinQuestionnaireResponse!.groupBy!.mockResolvedValue([{ skinTypeId: oily, _count: { _all: 6 } }]);
    db.skinConcern!.findMany!.mockResolvedValue([
      { id: acne, code: 'ACNE', name: 'Acne' },
      { id: dryness, code: 'DRYNESS', name: 'Dryness' },
    ]);
    db.skinType!.findMany!.mockResolvedValue([{ id: oily, code: 'OILY', name: 'Oily' }]);

    app = buildFullApp(db);
  });

  it('returns the sales summary', async () => {
    const res = await getAnalytics();

    expect(res.status).toBe(200);
    expect(res.body.data.salesSummary).toEqual({
      completedOrders: 4,
      revenue: 1000,
      averageOrderValue: 250,
      itemsSold: 9,
      ordersByStatus: { DELIVERED: 3, PICKED_UP: 1, CANCELLED: 2 },
    });
    expect(res.body.data.range).toEqual({ from: null, to: null });
  });

  it('ranks top products and top categories', async () => {
    const res = await getAnalytics('?top=2');

    expect(res.body.data.topProducts).toEqual([
      { productId: serum, name: 'Serum', quantitySold: 5, revenue: 500 },
      { productId: toner, name: 'Toner', quantitySold: 3, revenue: 450 },
    ]);
    expect(res.body.data.topCategories).toEqual([
      { categoryId: serums, name: 'Serums', quantitySold: 8, revenue: 950 },
      { categoryId: cleansers, name: 'Cleansers', quantitySold: 4, revenue: 500 },
    ]);
  });

  it('returns customer statistics', async () => {
    const res = await getAnalytics();

    expect(res.body.data.customerStatistics).toEqual({
      totalCustomers: 10,
      activeCustomers: 8,
      suspendedCustomers: 2,
      newCustomers: 3,
      customersWithOrders: 3,
      repeatCustomers: 2,
    });
  });

  it('returns skin concern and skin type statistics from current profiles', async () => {
    const res = await getAnalytics();

    expect(res.body.data.skinStatistics).toEqual({
      profiles: 6,
      concerns: [
        { id: dryness, code: 'DRYNESS', name: 'Dryness', count: 5 },
        { id: acne, code: 'ACNE', name: 'Acne', count: 4 },
      ],
      skinTypes: [{ id: oily, code: 'OILY', name: 'Oily', count: 6 }],
    });
    expect(db.questionnaireResponseConcern!.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { response: { skinProfiles: { some: {} } } } }),
    );
  });

  it('applies the date range to order-based metrics', async () => {
    const res = await getAnalytics('?from=2026-09-01&to=2026-09-30');

    expect(res.status).toBe(200);
    expect(db.order!.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ['DELIVERED', 'PICKED_UP'] },
          placedAt: { gte: new Date('2026-09-01'), lte: new Date('2026-09-30') },
        },
      }),
    );
    expect(db.user!.count).toHaveBeenCalledWith({
      where: {
        role: 'CUSTOMER',
        deletedAt: null,
        createdAt: { gte: new Date('2026-09-01'), lte: new Date('2026-09-30') },
      },
    });
  });

  it('handles a store with no sales', async () => {
    db.order!.aggregate!.mockResolvedValue({ _count: { _all: 0 }, _sum: { totalAmount: null } });
    db.orderItem!.aggregate!.mockResolvedValue({ _sum: { quantity: null } });
    db.orderItem!.groupBy!.mockResolvedValue([]);

    const res = await getAnalytics();

    expect(res.body.data.salesSummary).toMatchObject({ completedOrders: 0, revenue: 0, averageOrderValue: 0, itemsSold: 0 });
    expect(res.body.data.topProducts).toEqual([]);
    expect(res.body.data.topCategories).toEqual([]);
    expect(db.product!.findMany).not.toHaveBeenCalled();
  });

  it.each([['?from=2026-10-01&to=2026-09-01'], ['?top=0'], ['?top=51'], ['?from=not-a-date']])(
    'rejects invalid query %s (422)',
    async (query) => {
      const res = await getAnalytics(query);
      expect(res.status).toBe(422);
    },
  );
});

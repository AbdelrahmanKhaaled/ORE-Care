import { describe, expect, it } from 'vitest';

import {
  assertExecutionAllowed,
  databaseNameOf,
  executeCleanup,
  parseCleanupArgs,
  planCleanup,
} from '@/modules/erp/catalog-cleanup.js';

import { createFakeErpPrisma } from '../../helpers/fake-erp-prisma.js';

function seeded() {
  const db = createFakeErpPrisma();
  db.seed('brand', { id: 'b-erp', name: 'Real' });
  db.seed('brand', { id: 'b-old', name: 'Old' });
  db.seed('product', { id: 'p-erp', erpExternalId: 'ERP-1', brandId: 'b-erp' });
  db.seed('product', { id: 'p-legacy', erpExternalId: 'LEGACY-p-legacy', brandId: 'b-old' });
  db.seed('product', { id: 'p-null', erpExternalId: null, brandId: 'b-old' });
  db.seed('category', { id: 'c-erp', erpExternalId: 'C1' });
  db.seed('category', { id: 'c-old', erpExternalId: null });
  db.seed('branch', { id: 'br-erp', erpExternalId: 'B1' });
  db.seed('branch', { id: 'br-old', erpExternalId: 'LEGACY-br-old' });
  db.seed('order', { id: 'o-dummy' });
  db.seed('order', { id: 'o-real' });
  db.seed('orderItem', { id: 'i1', orderId: 'o-dummy', productId: 'p-legacy' });
  db.seed('orderItem', { id: 'i2', orderId: 'o-real', productId: 'p-erp' });
  db.seed('loyaltyTransaction', { id: 'l1', userId: 'u1', orderId: 'o-dummy', pointsDelta: 10, reversedTransactionId: null });
  db.seed('loyaltyTransaction', { id: 'l2', userId: 'u1', orderId: 'o-real', pointsDelta: 5, reversedTransactionId: null });
  db.seed('loyaltyAccount', { userId: 'u1', balance: 15 });
  db.seed('couponRedemption', { id: 'r1', couponId: 'k1', orderId: 'o-dummy' });
  db.seed('couponRedemption', { id: 'r2', couponId: 'k1', orderId: 'o-real' });
  db.seed('coupon', { id: 'k1', timesUsed: 2 });
  db.seed('cartItem', { id: 'ci1', productId: 'p-legacy' });
  db.seed('cartItem', { id: 'ci2', productId: 'p-erp' });
  return db;
}

describe('catalog cleanup', () => {
  it('dry run (plan) reports what would be removed and changes nothing', async () => {
    const db = seeded();
    const snapshot = () => JSON.stringify(Object.fromEntries(Object.entries(db.tables).filter(([, rows]) => rows.length > 0)));
    const before = snapshot();
    const plan = await planCleanup(db.prisma, { orders: 'legacy' });
    expect(plan).toMatchObject({ products: 2, categories: 1, brands: 1, branches: 1, orders: 1, orderItems: 1, loyaltyTransactions: 1, couponRedemptions: 1, blockers: [] });
    expect(plan.carts.itemsRemoved).toBe(1);
    expect(snapshot()).toBe(before);
  });

  it('removes only dummy records and keeps ERP data, real orders and derived counters consistent', async () => {
    const db = seeded();
    await executeCleanup(db.prisma, { orders: 'legacy' });
    const ids = (model: string) => db.tables[model]!.map((r) => r.id);
    expect(ids('product')).toEqual(['p-erp']);
    expect(ids('category')).toEqual(['c-erp']);
    expect(ids('brand')).toEqual(['b-erp']);
    expect(ids('branch')).toEqual(['br-erp']);
    expect(ids('order')).toEqual(['o-real']);
    expect(ids('loyaltyTransaction')).toEqual(['l2']);
    expect(db.tables['loyaltyAccount']![0]!.balance).toBe(5);
    expect(db.tables['coupon']![0]!.timesUsed).toBe(1);
  });

  it('orders scope "all" also removes real-looking test orders and "none" keeps every order', async () => {
    const all = seeded();
    await executeCleanup(all.prisma, { orders: 'all' });
    expect(all.tables.order).toHaveLength(0);
    const none = seeded();
    await executeCleanup(none.prisma, { orders: 'none' });
    expect(none.tables.order).toHaveLength(2);
  });

  it('refuses (and rolls back) when a kept order still picks up at a dummy branch', async () => {
    const db = seeded();
    db.seed('orderPickup', { orderId: 'o-real', branchId: 'br-old' });
    await expect(executeCleanup(db.prisma, { orders: 'legacy' })).rejects.toThrow('Cleanup refused');
    expect(db.tables['product']!).toHaveLength(3);
  });

  describe('safeguards', () => {
    it('defaults to a dry run and parses explicit flags', () => {
      expect(parseCleanupArgs([])).toEqual({ execute: false, confirmDatabase: null, allowProduction: false, orders: 'legacy' });
      expect(parseCleanupArgs(['--execute', '--confirm-database=ore', '--orders=all'])).toMatchObject({ execute: true, confirmDatabase: 'ore', orders: 'all' });
      expect(() => parseCleanupArgs(['--orders=bogus'])).toThrow();
      expect(() => parseCleanupArgs(['--wipe'])).toThrow('Unknown argument');
    });

    it('requires the database name to be confirmed and production to be explicitly allowed', () => {
      const env = { DATABASE_URL: 'mysql://user:pw@host:3306/ore_care_v2', NODE_ENV: 'development' };
      expect(databaseNameOf(env.DATABASE_URL)).toBe('ore_care_v2');
      expect(() => assertExecutionAllowed(parseCleanupArgs(['--execute']), env)).toThrow('--confirm-database=ore_care_v2');
      expect(() => assertExecutionAllowed(parseCleanupArgs(['--execute', '--confirm-database=other']), env)).toThrow();
      expect(() => assertExecutionAllowed(parseCleanupArgs(['--execute', '--confirm-database=ore_care_v2']), env)).not.toThrow();
      const prod = { ...env, NODE_ENV: 'production' };
      expect(() => assertExecutionAllowed(parseCleanupArgs(['--execute', '--confirm-database=ore_care_v2']), prod)).toThrow('production');
      expect(() => assertExecutionAllowed(parseCleanupArgs(['--execute', '--confirm-database=ore_care_v2', '--allow-production']), prod)).not.toThrow();
    });
  });
});

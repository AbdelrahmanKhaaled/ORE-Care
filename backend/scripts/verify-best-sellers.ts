/**
 * Real-database check of GET /products/best-sellers (vitest runs with a fake DATABASE_URL, so this runs through tsx):
 *   npx tsx scripts/verify-best-sellers.ts
 * Creates a tagged user, products and orders, asserts aggregation, ordering, exclusions and pagination against MySQL,
 * then removes everything it created.
 */
import assert from 'node:assert/strict';

import { config } from 'dotenv';

import { generateUuidV7 } from '../src/common/utils/uuid.js';
import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { CatalogRepository } from '../src/modules/catalog/catalog.repository.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

config({ quiet: true });
const tag = `bstest${Date.now()}`;
const ids = { user: generateUuidV7(), products: [] as string[], orders: [] as string[] };
const service = new CatalogService(new CatalogRepository(prisma));
const slug = (n: string) => `${tag}-${n}`;

async function product(n: string, over: Record<string, unknown> = {}) {
  const id = generateUuidV7();
  ids.products.push(id);
  await prisma.product.create({ data: { id, erpExternalId: slug(n), name: slug(n), slug: slug(n), regularPrice: 10, status: 'ACTIVE', ...over } as never });
  return id;
}
async function order(status: string, lines: [string, number][]) {
  const id = generateUuidV7();
  ids.orders.push(id);
  await prisma.order.create({
    data: {
      id, orderNumber: `${tag}-${ids.orders.length}`.slice(0, 30), userId: ids.user, status, fulfillmentType: 'DELIVERY', currency: 'SAR',
      subtotalAmount: 10, totalAmount: 10, customerName: 'T', customerPhone: '+966500000000',
      items: { create: lines.map(([productId, quantity]) => ({ id: generateUuidV7(), productId, productName: 'x', brandName: 'x', sku: 'x', unitPrice: 10, quantity, lineTotal: 10 * quantity })) },
    } as never,
  });
}

async function main() {
  await prisma.user.create({ data: { id: ids.user, fullName: tag, phoneCountryCode: '+966', phoneNumber: '500000000', phoneE164: `+9665${tag.slice(-8)}`, passwordHash: 'x' } as never });
  const baseline = (await service.listBestSellers(1, 1)).pagination.total;
  const a = await product('a'); const b = await product('b'); const c = await product('c'); const d = await product('d');
  const never = await product('never-sold'); const archived = await product('archived', { status: 'ARCHIVED' });
  const deleted = await product('deleted', { deletedAt: new Date() }); const onlyPending = await product('only-pending-cancelled');

  await order('DELIVERED', [[a, 5], [b, 2]]);       // counts
  await order('CONFIRMED', [[a, 1], [c, 4]]);       // counts
  await order('PICKED_UP', [[b, 1], [d, 1]]);       // counts
  await order('PENDING', [[onlyPending, 50], [b, 50]]);    // never counts
  await order('CANCELLED', [[onlyPending, 50], [c, 50]]);  // never counts
  await order('DELIVERED', [[archived, 99], [deleted, 99]]); // sold but not visible

  // a = 6, c = 4, b = 3, d = 1
  const all = await service.listBestSellers(1, 100);
  const mine = all.items.filter((i) => i.slug.startsWith(tag)).map((i) => i.slug.replace(`${tag}-`, ''));
  assert.deepEqual(mine, ['a', 'c', 'b', 'd'], 'aggregation + ordering (sold DESC), PENDING/CANCELLED/archived/deleted/zero-sales excluded');
  assert.equal(all.pagination.total, baseline + 4);
  for (const excluded of [never, archived, deleted, onlyPending]) assert.ok(!all.items.some((i) => i.id === excluded));
  console.log('PASS aggregation, ordering and exclusions: a(6) > c(4) > b(3) > d(1)');

  // pagination over the complete ranking
  const pageSize = 2;
  const seen: string[] = [];
  for (let page = 1; page <= Math.ceil((baseline + 4) / pageSize); page += 1) {
    const result = await service.listBestSellers(page, pageSize);
    assert.ok(result.items.length <= pageSize);
    assert.equal(result.pagination.total, baseline + 4);
    seen.push(...result.items.map((i) => i.id));
  }
  assert.deepEqual(seen, all.items.map((i) => i.id), 'pages concatenate to the full ranking with no gaps or repeats');
  assert.equal(new Set(seen).size, seen.length);
  console.log('PASS pagination');
  assert.deepEqual((await service.listBestSellers(9999, 20)).items, []);
  console.log('PASS empty page past the end');
}

main()
  .catch((error: unknown) => { console.error('FAIL', error); process.exitCode = 1; })
  .finally(async () => {
    await prisma.orderItem.deleteMany({ where: { orderId: { in: ids.orders } } });
    await prisma.order.deleteMany({ where: { id: { in: ids.orders } } });
    await prisma.product.deleteMany({ where: { id: { in: ids.products } } });
    await prisma.user.deleteMany({ where: { id: ids.user } });
    await disconnectPrisma();
  });

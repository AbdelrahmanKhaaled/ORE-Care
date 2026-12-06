/**
 * Real-database check of GET /products/flash-deals (vitest runs with a fake DATABASE_URL, so this runs through tsx):
 *   npx tsx scripts/verify-flash-deals.ts
 * Inserts tagged products, asserts the SQL filter, pagination and empty pages, then deletes its own rows.
 */
import assert from 'node:assert/strict';

import { config } from 'dotenv';

import { generateUuidV7 } from '../src/common/utils/uuid.js';
import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { CatalogRepository } from '../src/modules/catalog/catalog.repository.js';
import { CatalogService } from '../src/modules/catalog/catalog.service.js';

config({ quiet: true });
const tag = `flashtest-${Date.now()}`;
const created: string[] = [];
const service = new CatalogService(new CatalogRepository(prisma));

async function product(name: string, over: Record<string, unknown>) {
  const id = generateUuidV7();
  created.push(id);
  await prisma.product.create({
    data: { id, erpExternalId: `${tag}-${name}`, name: `${tag} ${name}`, slug: `${tag}-${name}`, regularPrice: 100, status: 'ACTIVE', erpOnSale: true, salePrice: 80, ...over } as never,
  });
}

async function main() {
  const before = (await service.listFlashDeals(1, 1)).pagination.total;
  await product('ok-a', {});
  await product('ok-b', { salePrice: 50 });
  await product('inactive', { status: 'ARCHIVED' });
  await product('deleted', { deletedAt: new Date() });
  await product('not-on-sale', { erpOnSale: false });
  await product('flag-null', { erpOnSale: null });
  await product('no-sale-price', { salePrice: null });
  await product('sale-equals-regular', { salePrice: 100 });
  await product('sale-above-regular', { salePrice: 120 });
  await product('zero-sale', { salePrice: 0 });

  const all = await service.listFlashDeals(1, 100);
  const mine = all.items.filter((i) => i.slug.startsWith(tag));
  assert.deepEqual(mine.map((i) => i.slug.replace(`${tag}-`, '')).sort(), ['ok-a', 'ok-b'], 'only valid sale products');
  assert.ok(mine.every((i) => i.onSale && i.salePrice !== null && i.salePrice < i.regularPrice && i.price === i.salePrice));
  assert.equal(all.pagination.total, before + 2);
  console.log('PASS filter: included ok-a, ok-b; excluded inactive, deleted, not-on-sale, null flag, null/zero/equal/higher sale price');

  const p1 = await service.listFlashDeals(1, 1);
  const p2 = await service.listFlashDeals(2, 1);
  assert.equal(p1.items.length, 1);
  assert.equal(p1.pagination.total, before + 2);
  assert.equal(p1.pagination.totalPages, before + 2);
  assert.notEqual(p1.items[0]!.id, p2.items[0]!.id);
  console.log('PASS pagination');

  const empty = await service.listFlashDeals(9999, 20);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.pagination.total, before + 2);
  console.log('PASS empty page past the end');
}

main()
  .catch((error: unknown) => { console.error('FAIL', error); process.exitCode = 1; })
  .finally(async () => { await prisma.product.deleteMany({ where: { id: { in: created } } }); await disconnectPrisma(); });

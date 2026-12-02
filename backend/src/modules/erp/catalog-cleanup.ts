import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Removes the pre-INBUCO dummy catalog and the test transactions built on it.
 *
 * What is "dummy": products without an ERP id (or with the `LEGACY-` id the migration gave them), categories without an
 * ERP id, branches with a `LEGACY-` ERP id, brands left with no remaining product, and orders that contain a dummy product
 * (or, with `orders: 'all'`, every order). Real ERP records, admin accounts, permissions, settings and integration
 * configuration are never selected. Everything runs in ONE transaction: any failure rolls the whole cleanup back.
 */
export type OrderScope = 'legacy' | 'all' | 'none';

export interface CleanupOptions {
  orders: OrderScope;
}

export interface CleanupPlan {
  products: number;
  categories: number;
  brands: number;
  branches: number;
  orders: number;
  orderItems: number;
  carts: { itemsRemoved: number };
  loyaltyTransactions: number;
  couponRedemptions: number;
  /** Pickup orders (outside the deleted set) that reference a dummy branch: execution is refused while any exist. */
  blockers: string[];
}

const LEGACY_PREFIX = 'LEGACY-';

interface Selection {
  productIds: string[];
  categoryIds: string[];
  branchIds: string[];
  orderIds: string[];
}

async function select(db: Prisma.TransactionClient | PrismaClient, options: CleanupOptions): Promise<Selection> {
  const products = await db.product.findMany({ select: { id: true, erpExternalId: true } });
  const productIds = products.filter((p) => !p.erpExternalId || p.erpExternalId.startsWith(LEGACY_PREFIX)).map((p) => p.id);
  const categories = await db.category.findMany({ select: { id: true, erpExternalId: true } });
  const categoryIds = categories.filter((c) => !c.erpExternalId).map((c) => c.id);
  const branches = await db.branch.findMany({ select: { id: true, erpExternalId: true } });
  const branchIds = branches.filter((b) => b.erpExternalId.startsWith(LEGACY_PREFIX)).map((b) => b.id);

  let orderIds: string[] = [];
  if (options.orders === 'all') {
    orderIds = (await db.order.findMany({ select: { id: true } })).map((o) => o.id);
  } else if (options.orders === 'legacy') {
    const dummyIds = new Set(productIds);
    const items = await db.orderItem.findMany({ select: { orderId: true, productId: true } });
    orderIds = [...new Set(items.filter((i) => i.productId === null || dummyIds.has(i.productId)).map((i) => i.orderId))];
  }
  return { productIds, categoryIds, branchIds, orderIds };
}

export async function planCleanup(prisma: PrismaClient, options: CleanupOptions): Promise<CleanupPlan> {
  const sel = await select(prisma, options);
  const orderSet = new Set(sel.orderIds);
  const [brands, orderItems, carts, loyalty, redemptions, pickups] = await Promise.all([
    brandsToDelete(prisma, sel.productIds),
    prisma.orderItem.findMany({ where: { orderId: { in: sel.orderIds } }, select: { id: true } }),
    prisma.cartItem.findMany({ where: { productId: { in: sel.productIds } }, select: { id: true } }),
    prisma.loyaltyTransaction.findMany({ where: { orderId: { in: sel.orderIds } }, select: { id: true } }),
    prisma.couponRedemption.findMany({ where: { orderId: { in: sel.orderIds } }, select: { id: true } }),
    prisma.orderPickup.findMany({ where: { branchId: { in: sel.branchIds } }, select: { orderId: true } }),
  ]);
  return {
    products: sel.productIds.length,
    categories: sel.categoryIds.length,
    brands: brands.length,
    branches: sel.branchIds.length,
    orders: sel.orderIds.length,
    orderItems: orderItems.length,
    carts: { itemsRemoved: carts.length },
    loyaltyTransactions: loyalty.length,
    couponRedemptions: redemptions.length,
    blockers: pickups.filter((p) => !orderSet.has(p.orderId)).map((p) => `order ${p.orderId} picks up at a dummy branch but is not selected for deletion`),
  };
}

/** Brands that no product (dummy products are about to go) will reference any more. */
async function brandsToDelete(db: Prisma.TransactionClient | PrismaClient, dummyProductIds: string[]): Promise<string[]> {
  const dummy = new Set(dummyProductIds);
  const remaining = await db.product.findMany({ select: { id: true, brandId: true } });
  const used = new Set(remaining.filter((p) => !dummy.has(p.id) && p.brandId).map((p) => p.brandId as string));
  return (await db.brand.findMany({ select: { id: true } })).map((b) => b.id).filter((id) => !used.has(id));
}

export async function executeCleanup(prisma: PrismaClient, options: CleanupOptions): Promise<CleanupPlan> {
  return prisma.$transaction(
    async (tx) => {
      const plan = await planCleanup(tx as unknown as PrismaClient, options);
      if (plan.blockers.length > 0) throw new Error(`Cleanup refused: ${plan.blockers.join('; ')}`);
      const sel = await select(tx, options);
      const orderIds = sel.orderIds;

      // 1. Orders and everything that restricts their deletion (children with `Cascade` go with the order).
      if (orderIds.length > 0) {
        const ledger = await tx.loyaltyTransaction.findMany({ where: { orderId: { in: orderIds } }, select: { id: true, userId: true, reversedTransactionId: true } });
        await tx.loyaltyTransaction.deleteMany({ where: { id: { in: ledger.filter((l) => l.reversedTransactionId).map((l) => l.id) } } });
        await tx.loyaltyTransaction.deleteMany({ where: { orderId: { in: orderIds } } });
        const redemptions = await tx.couponRedemption.findMany({ where: { orderId: { in: orderIds } }, select: { couponId: true } });
        await tx.couponRedemption.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.returnRequest.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.shipment.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.erpOrderSubmission.deleteMany({ where: { orderId: { in: orderIds } } });
        await tx.order.deleteMany({ where: { id: { in: orderIds } } });

        // Keep derived counters consistent with what is left.
        for (const userId of new Set(ledger.map((l) => l.userId))) {
          const remaining = await tx.loyaltyTransaction.findMany({ where: { userId }, select: { pointsDelta: true } });
          await tx.loyaltyAccount.updateMany({ where: { userId }, data: { balance: remaining.reduce((sum, r) => sum + r.pointsDelta, 0) } });
        }
        for (const couponId of new Set(redemptions.map((r) => r.couponId))) {
          const used = await tx.couponRedemption.count({ where: { couponId } });
          await tx.coupon.updateMany({ where: { id: couponId }, data: { timesUsed: used } });
        }
      }

      // 2. Dummy products (images, tags, category links, stock, movements, wishlist, cart lines, reviews cascade).
      if (sel.productIds.length > 0) {
        await tx.routineStep.deleteMany({ where: { productId: { in: sel.productIds } } });
        await tx.product.deleteMany({ where: { id: { in: sel.productIds } } });
      }

      // 3. Categories: detach the hierarchy first (parent links restrict deletion), then delete.
      if (sel.categoryIds.length > 0) {
        await tx.category.updateMany({ where: { id: { in: sel.categoryIds } }, data: { parentId: null } });
        await tx.category.deleteMany({ where: { id: { in: sel.categoryIds } } });
      }

      // 4. Brands nothing references any more, and dummy branches.
      const brandIds = await brandsToDelete(tx, []);
      if (brandIds.length > 0) await tx.brand.deleteMany({ where: { id: { in: brandIds } } });
      if (sel.branchIds.length > 0) await tx.branch.deleteMany({ where: { id: { in: sel.branchIds } } });
      return plan;
    },
    { maxWait: 10_000, timeout: 300_000 },
  );
}

export interface CleanupArgs {
  execute: boolean;
  confirmDatabase: string | null;
  allowProduction: boolean;
  orders: OrderScope;
}

export function parseCleanupArgs(argv: string[]): CleanupArgs {
  const args: CleanupArgs = { execute: false, confirmDatabase: null, allowProduction: false, orders: 'legacy' };
  for (const arg of argv) {
    if (arg === '--execute') args.execute = true;
    else if (arg === '--allow-production') args.allowProduction = true;
    else if (arg.startsWith('--confirm-database=')) args.confirmDatabase = arg.slice('--confirm-database='.length);
    else if (arg.startsWith('--orders=')) {
      const value = arg.slice('--orders='.length);
      if (value !== 'legacy' && value !== 'all' && value !== 'none') throw new Error(`--orders must be legacy, all or none (got "${value}")`);
      args.orders = value;
    } else if (arg !== '--dry-run') throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

/** Name of the database in a mysql:// URL (credentials never printed). */
export function databaseNameOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')) || null;
  } catch {
    return null;
  }
}

/** Throws unless every safeguard for a destructive run is satisfied. */
export function assertExecutionAllowed(args: CleanupArgs, env: { DATABASE_URL?: string; NODE_ENV?: string }): void {
  const database = databaseNameOf(env.DATABASE_URL);
  if (!database) throw new Error('DATABASE_URL is not set or has no database name');
  if (args.confirmDatabase !== database) {
    throw new Error(`Refusing to run: pass --confirm-database=${database} to confirm the target database`);
  }
  if (env.NODE_ENV === 'production' && !args.allowProduction) {
    throw new Error('Refusing to run against production without --allow-production (needs explicit approval)');
  }
}

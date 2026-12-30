import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { ProductIntelligenceRepository } from '../product-intelligence/product-intelligence.repository.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ErpSyncStatus, ErpSyncType, ProductStatus } from '../../generated/prisma/enums.js';
import type { InbucoCatalogSource } from './inbuco.client.js';
import {
  cleanBrandName,
  erpSlug,
  mapBranch,
  mapCategory,
  mapProductFields,
  normalizeBrandName,
  shortHash,
  slugify,
} from './inbuco.mappers.js';
import type { InbucoBranch, InbucoCategory, InbucoProduct, InbucoStockItem } from './inbuco.types.js';

export const PRODUCTS_CHECKPOINT = 'products';
const PRODUCT_BATCH = 50;
const STOCK_BATCH = 100;
const TX_OPTIONS = { maxWait: 10_000, timeout: 120_000 } as const;
/** A RUNNING row older than this is considered dead (process crashed) and no longer blocks a new run. */
const STALE_RUN_MS = 30 * 60 * 1000;
/** Re-read this much before the stored checkpoint; upserts are idempotent so overlap is harmless and avoids gaps. */
const CHECKPOINT_OVERLAP_MS = 5_000;

type Tx = Prisma.TransactionClient;

export interface SyncSummary {
  store?: { synced: boolean };
  branches?: { created: number; updated: number; deactivated: number; invalid: number };
  categories?: { created: number; updated: number; deactivated: number; invalid: number; orphanParents: number };
  products?: {
    fetched: number;
    created: number;
    updated: number;
    archived: number;
    reactivated: number;
    stale: number;
    invalid: number;
    skuConflicts: number;
    unknownCategory: number;
    unknownBranch: number;
    brandsCreated: number;
  };
  stock?: { fetched: number; updated: number; unknownProducts: number; unknownBranch: number; invalid: number };
  warnings?: string[];
  checkpoint?: string;
}

export interface SyncRunResult {
  runId: string;
  type: ErpSyncType;
  status: ErpSyncStatus;
  startedAt: Date;
  finishedAt: Date;
  summary: SyncSummary;
}

/** `runId` is known as soon as the run is registered; `done` settles when it finishes (rejects on failure). */
export interface SyncRunHandle {
  runId: string;
  done: Promise<SyncRunResult>;
}

export interface ErpSyncDependencies {
  prisma: PrismaClient;
  source: InbucoCatalogSource;
  now?: () => Date;
}

const toJson = (summary: SyncSummary) => JSON.parse(JSON.stringify(summary)) as Prisma.InputJsonValue;

/**
 * INBUCO is the single source of truth for catalog, branches and stock.
 *
 * Precedence rules (also in docs/integrations/inbuco-phase1.md):
 *  - Products endpoint (full + incremental) owns catalog fields, brand, category, image, price and `active`.
 *  - Stock endpoint owns `price`, `available` and per-branch quantities and always overwrites them (values are SET, never added).
 *  - Product payloads write stock/price only for new products or when they are not older than the stored `erpUpdatedAt`.
 *  - `Inventory.reservedQuantity` is local state and is never read or written by synchronisation.
 *  - Nothing is ever deleted: ERP-inactive/missing records are archived/deactivated.
 */
export class ErpSyncService {
  private readonly prisma: PrismaClient;
  private readonly source: InbucoCatalogSource;
  private readonly now: () => Date;
  private readonly intelligence: ProductIntelligenceRepository;

  constructor(deps: ErpSyncDependencies) {
    this.prisma = deps.prisma;
    this.source = deps.source;
    this.now = deps.now ?? (() => new Date());
    this.intelligence = new ProductIntelligenceRepository(deps.prisma);
  }

  /** Initial import: store, branches, categories, every product page, stock. Missing records are archived only at the very end. */
  startFull(triggeredBy: string | null = null): Promise<SyncRunHandle> {
    return this.begin(ErpSyncType.FULL, triggeredBy, async (summary) => {
      // 1. Read EVERYTHING first: a failing page aborts the run before any database write.
      const store = await this.source.store();
      const branches = await this.source.branches();
      const categories = await this.source.categories();
      const products = await this.source.products();
      const stock = await this.source.stock();

      // 2. Write phase.
      await this.writeStore(store);
      summary.store = { synced: true };
      summary.branches = await this.writeBranches(branches.items, branches.invalid.length);
      summary.categories = await this.writeCategories(categories.items, categories.invalid.length);
      const context = await this.loadContext();
      summary.products = await this.writeProducts(products.items, products.invalid.length, context);
      summary.stock = await this.writeStock(stock.items, stock.invalid.length, context);
      this.noteInvalid(summary, 'branch', branches.invalid);
      this.noteInvalid(summary, 'category', categories.invalid);
      this.noteInvalid(summary, 'product', products.invalid);
      this.noteInvalid(summary, 'stock', stock.invalid);

      // 3. Only now that every page succeeded may missing records be deactivated.
      const missingSeen = {
        products: products.seenIds,
        branches: branches.seenIds,
        categories: categories.seenIds,
      };
      await this.archiveMissing(missingSeen, summary);
      await this.saveCheckpoint(PRODUCTS_CHECKPOINT, products.firstServerTime);
      summary.checkpoint = products.firstServerTime;
    });
  }

  /** Changed products since the stored checkpoint, plus a refresh of branches, categories and stock. */
  startIncremental(triggeredBy: string | null = null): Promise<SyncRunHandle> {
    return this.begin(ErpSyncType.INCREMENTAL, triggeredBy, (summary) => this.incremental(summary, false));
  }

  /**
   * 24-hour reconciliation (safety net behind the webhooks): the incremental run (products changed since the last
   * successful checkpoint, branches, the whole category list, the stock endpoint) plus deactivation of ERP categories
   * that are no longer in INBUCO's list. Products are never deleted or archived for being absent from a delta.
   * The checkpoint advances only when every step succeeded; a failed run keeps the previous one for the next retry.
   */
  startReconciliation(triggeredBy: string | null = null): Promise<SyncRunHandle> {
    return this.begin(ErpSyncType.RECONCILIATION, triggeredBy, (summary) => this.incremental(summary, true));
  }

  async runReconciliation(triggeredBy: string | null = null): Promise<SyncRunResult> {
    return (await this.startReconciliation(triggeredBy)).done;
  }

  /**
   * INBUCO product.updated notification: the same writer as the synchronisation (upsert by INBUCO id, stale payloads
   * skipped by updatedAt, brand derived, category linked, ERP image, price, total + branch stock SET). Local enrichment
   * and reservations are never touched; nothing is deleted. Does not move the reconciliation checkpoint.
   */
  async applyProductNotification(items: InbucoProduct[]): Promise<NonNullable<SyncSummary['products']>> {
    const context = await this.loadContext();
    return this.writeProducts(items, 0, context);
  }

  /**
   * INBUCO category.updated notification, documented as "the WHOLE list - replace yours": every category is upserted
   * with its hierarchy and active flag, and ERP categories missing from the list are deactivated (never deleted).
   * An empty list is refused by the caller, so a bad delivery cannot deactivate the whole tree.
   */
  async applyCategoryList(items: InbucoCategory[], seenIds: Set<string>): Promise<NonNullable<SyncSummary['categories']>> {
    const result = await this.writeCategories(items, seenIds.size - items.length);
    result.deactivated = await this.deactivateMissingCategories(seenIds);
    return result;
  }

  /**
   * INBUCO stock.updated notification (the documented examples show stock changing through it alone): price, total and
   * per-branch quantities are SET with the stock-endpoint writer; `active:false` only deactivates. Reservations and
   * enrichment are never touched. Deliveries older than the product's last stock write (by sentAt) are skipped.
   */
  async applyStockNotification(items: InbucoStockItem[], sentAt: Date) {
    const context = await this.loadContext();
    return this.writeStock(items, 0, context, sentAt);
  }

  private async deactivateMissingCategories(seenIds: Set<string>): Promise<number> {
    if (seenIds.size === 0) return 0;
    return this.prisma.$transaction(async (tx) => {
      const active = await tx.category.findMany({ where: { isActive: true, erpExternalId: { not: null } }, select: { id: true, erpExternalId: true } });
      const missing = active.filter((c) => !seenIds.has(c.erpExternalId as string)).map((c) => c.id);
      if (missing.length) await tx.category.updateMany({ where: { id: { in: missing } }, data: { isActive: false } });
      return missing.length;
    }, TX_OPTIONS);
  }

  private async incremental(summary: SyncSummary, deactivateMissingCategories: boolean): Promise<void> {
      const checkpoint = await this.prisma.erpSyncCheckpoint.findUnique({ where: { resource: PRODUCTS_CHECKPOINT } });
      if (!checkpoint) throw AppError.conflict('No checkpoint exists yet: run the initial full synchronisation first');
      const since = new Date(new Date(checkpoint.value).getTime() - CHECKPOINT_OVERLAP_MS).toISOString();

      const store = await this.source.store();
      const branches = await this.source.branches();
      const categories = await this.source.categories();
      const products = await this.source.products(since);
      const stock = await this.source.stock();

      await this.writeStore(store);
      summary.store = { synced: true };
      summary.branches = await this.writeBranches(branches.items, branches.invalid.length);
      summary.categories = await this.writeCategories(categories.items, categories.invalid.length);
      if (deactivateMissingCategories) summary.categories.deactivated = await this.deactivateMissingCategories(categories.seenIds);
      const context = await this.loadContext();
      summary.products = await this.writeProducts(products.items, products.invalid.length, context);
      summary.stock = await this.writeStock(stock.items, stock.invalid.length, context);
      this.noteInvalid(summary, 'category', categories.invalid);
      this.noteInvalid(summary, 'product', products.invalid);
      this.noteInvalid(summary, 'stock', stock.invalid);

      await this.saveCheckpoint(PRODUCTS_CHECKPOINT, products.firstServerTime);
      summary.checkpoint = products.firstServerTime;
  }

  /** Stock and price refresh only (dedicated Stock endpoint). Does not move the product checkpoint. */
  startStock(triggeredBy: string | null = null): Promise<SyncRunHandle> {
    return this.begin(ErpSyncType.STOCK, triggeredBy, async (summary) => {
      const branches = await this.source.branches();
      const stock = await this.source.stock();
      summary.branches = await this.writeBranches(branches.items, branches.invalid.length);
      const context = await this.loadContext();
      summary.stock = await this.writeStock(stock.items, stock.invalid.length, context);
      this.noteInvalid(summary, 'stock', stock.invalid);
    });
  }

  /** Awaitable forms (scripts, tests): resolve when the run finished. */
  async runFull(triggeredBy: string | null = null): Promise<SyncRunResult> { return (await this.startFull(triggeredBy)).done; }
  async runIncremental(triggeredBy: string | null = null): Promise<SyncRunResult> { return (await this.startIncremental(triggeredBy)).done; }
  async runStock(triggeredBy: string | null = null): Promise<SyncRunResult> { return (await this.startStock(triggeredBy)).done; }

  async getStatus() {
    const [store, checkpoint, lastRun, lastSuccess, lastFailure, running, counts] = await Promise.all([
      this.prisma.erpStore.findFirst(),
      this.prisma.erpSyncCheckpoint.findUnique({ where: { resource: PRODUCTS_CHECKPOINT } }),
      this.prisma.erpSyncRun.findFirst({ orderBy: { startedAt: 'desc' } }),
      this.prisma.erpSyncRun.findFirst({ where: { status: ErpSyncStatus.SUCCESS }, orderBy: { startedAt: 'desc' } }),
      this.prisma.erpSyncRun.findFirst({ where: { status: ErpSyncStatus.FAILED }, orderBy: { startedAt: 'desc' } }),
      this.prisma.erpSyncRun.findFirst({
        where: { status: ErpSyncStatus.RUNNING, startedAt: { gt: new Date(this.now().getTime() - STALE_RUN_MS) } },
      }),
      Promise.all([
        this.prisma.product.count({ where: { deletedAt: null } }),
        this.prisma.product.count({ where: { deletedAt: null, status: ProductStatus.ACTIVE } }),
        this.prisma.category.count({ where: { erpExternalId: { not: null } } }),
        this.prisma.branch.count({ where: { isActive: true } }),
      ]),
    ]);
    return {
      store,
      checkpoint: checkpoint ? { value: checkpoint.value, updatedAt: checkpoint.updatedAt } : null,
      isRunning: Boolean(running),
      lastRun,
      lastSuccessfulRun: lastSuccess,
      lastFailedRun: lastFailure,
      counts: { products: counts[0], activeProducts: counts[1], categories: counts[2], activeBranches: counts[3] },
    };
  }

  listRuns(limit = 20) {
    return this.prisma.erpSyncRun.findMany({ orderBy: { startedAt: 'desc' }, take: Math.min(Math.max(limit, 1), 100) });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Run bookkeeping
  // ---------------------------------------------------------------------------------------------------------------

  private async begin(type: ErpSyncType, triggeredBy: string | null, work: (summary: SyncSummary) => Promise<void>): Promise<SyncRunHandle> {
    const started = this.now();
    const active = await this.prisma.erpSyncRun.findFirst({
      where: { status: ErpSyncStatus.RUNNING, startedAt: { gt: new Date(started.getTime() - STALE_RUN_MS) } },
    });
    if (active) throw AppError.conflict('A synchronisation is already running', { runId: active.id });
    await this.prisma.erpSyncRun.updateMany({
      where: { status: ErpSyncStatus.RUNNING, startedAt: { lte: new Date(started.getTime() - STALE_RUN_MS) } },
      data: { status: ErpSyncStatus.FAILED, finishedAt: started, error: 'Interrupted: the process stopped before this run finished' },
    });

    const runId = generateUuidV7();
    await this.prisma.erpSyncRun.create({ data: { id: runId, type, status: ErpSyncStatus.RUNNING, startedAt: started, triggeredBy } });
    const summary: SyncSummary = {};
    const done = (async (): Promise<SyncRunResult> => {
    try {
      await work(summary);
      const finishedAt = this.now();
      await this.prisma.erpSyncRun.update({
        where: { id: runId },
        data: { status: ErpSyncStatus.SUCCESS, finishedAt, summary: toJson(summary) },
      });
      logger.info(`Inbuco ${type} synchronisation ${runId} finished`);
      return { runId, type, status: ErpSyncStatus.SUCCESS, startedAt: started, finishedAt, summary };
    } catch (error) {
      const finishedAt = this.now();
      const message = this.describeError(error);
      await this.prisma.erpSyncRun
        .update({ where: { id: runId }, data: { status: ErpSyncStatus.FAILED, finishedAt, error: message, summary: toJson(summary) } })
        .catch((updateError: unknown) => logger.error('Failed to record the failed synchronisation run', updateError));
      logger.warn(`Inbuco ${type} synchronisation ${runId} failed: ${message}`);
      throw error instanceof AppError ? error : AppError.serviceUnavailable(`Synchronisation failed: ${message}`, { runId });
    }
    })();
    return { runId, done };
  }

  /** Never includes headers, keys or response bodies: only a short, bounded message. */
  private describeError(error: unknown): string {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return message.replace(/\s+/g, ' ').slice(0, 900);
  }

  private noteInvalid(summary: SyncSummary, kind: string, invalid: { id: string | null; reason: string }[]): void {
    if (invalid.length === 0) return;
    summary.warnings ??= [];
    for (const record of invalid.slice(0, 10)) summary.warnings.push(`Skipped invalid ${kind} ${record.id ?? '(no id)'}: ${record.reason}`.slice(0, 300));
    if (invalid.length > 10) summary.warnings.push(`...and ${invalid.length - 10} more invalid ${kind} records`);
  }

  private async saveCheckpoint(resource: string, value: string): Promise<void> {
    await this.prisma.erpSyncCheckpoint.upsert({ where: { resource }, create: { resource, value }, update: { value } });
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Store / branches / categories
  // ---------------------------------------------------------------------------------------------------------------

  private async writeStore(store: { id: string; name: string; currency: string; pricesIncludeVat: boolean }): Promise<void> {
    const syncedAt = this.now();
    await this.prisma.$transaction(async (tx) => {
      await tx.erpStore.upsert({
        where: { erpExternalId: store.id },
        create: { erpExternalId: store.id, name: store.name, currency: store.currency.toUpperCase(), pricesIncludeVat: store.pricesIncludeVat, syncedAt },
        update: { name: store.name, currency: store.currency.toUpperCase(), pricesIncludeVat: store.pricesIncludeVat, syncedAt },
      });
      await tx.erpStore.deleteMany({ where: { erpExternalId: { not: store.id } } });
    }, TX_OPTIONS);
  }

  private async writeBranches(items: InbucoBranch[], invalid: number): Promise<NonNullable<SyncSummary['branches']>> {
    const result = { created: 0, updated: 0, deactivated: 0, invalid };
    const syncedAt = this.now();
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.branch.findMany({ select: { id: true, erpExternalId: true } });
      const byErpId = new Map(existing.map((b) => [b.erpExternalId, b.id]));
      let defaultTaken = false;
      for (const branch of items) {
        const isDefault: boolean = branch.isDefault && !defaultTaken;
        if (isDefault) defaultTaken = true;
        const fields = { ...mapBranch(branch), isDefault, isActive: true, erpSyncedAt: syncedAt, deletedAt: null };
        const id = byErpId.get(branch.id);
        if (id) {
          await tx.branch.update({ where: { id }, data: fields });
          result.updated += 1;
        } else {
          await tx.branch.create({
            data: { id: generateUuidV7(), erpExternalId: branch.id, slug: erpSlug(branch.code ?? branch.nameEn, 'branch', branch.id, 140), ...fields },
          });
          result.created += 1;
        }
      }
      // The default branch is whichever INBUCO marks as default now.
      if (items.length > 0) {
        await tx.branch.updateMany({ where: { erpExternalId: { notIn: items.filter((b) => b.isDefault).slice(0, 1).map((b) => b.id) }, isDefault: true }, data: { isDefault: false } });
      }
    }, TX_OPTIONS);
    return result;
  }

  private async writeCategories(items: InbucoCategory[], invalid: number): Promise<NonNullable<SyncSummary['categories']>> {
    const result = { created: 0, updated: 0, deactivated: 0, invalid, orphanParents: 0 };
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.category.findMany({ where: { erpExternalId: { not: null } }, select: { id: true, erpExternalId: true } });
      const localId = new Map(existing.map((c) => [c.erpExternalId as string, c.id]));
      // Pass 1: create/update every category without touching the hierarchy.
      for (const category of items) {
        const fields = { ...mapCategory(category), deletedAt: null };
        const id = localId.get(category.id);
        if (id) {
          await tx.category.update({ where: { id }, data: fields });
          result.updated += 1;
        } else {
          const created = await tx.category.create({
            data: {
              id: generateUuidV7(),
              erpExternalId: category.id,
              slug: erpSlug(category.nameEn ?? category.code, 'category', category.id, 120),
              ...fields,
            },
            select: { id: true },
          });
          localId.set(category.id, created.id);
          result.created += 1;
        }
      }
      // Pass 2: hierarchy. A parent that is unknown, the category itself, or part of a cycle becomes a root.
      const parentOf = new Map(items.map((c) => [c.id, c.parentId ?? null]));
      for (const category of items) {
        let parentErpId = category.parentId ?? null;
        if (parentErpId !== null) {
          const known = localId.has(parentErpId) && parentErpId !== category.id;
          let cyclic = false;
          for (let cursor: string | null = parentErpId, depth = 0; known && cursor && depth < 100; depth += 1) {
            if (cursor === category.id) {
              cyclic = true;
              break;
            }
            cursor = parentOf.get(cursor) ?? null;
          }
          if (!known || cyclic) {
            result.orphanParents += 1;
            parentErpId = null;
          }
        }
        await tx.category.update({
          where: { id: localId.get(category.id) as string },
          data: { parentId: parentErpId === null ? null : (localId.get(parentErpId) as string) },
        });
      }
    }, TX_OPTIONS);
    return result;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Products
  // ---------------------------------------------------------------------------------------------------------------

  private async loadContext() {
    const [branches, categories] = await Promise.all([
      this.prisma.branch.findMany({ select: { id: true, erpExternalId: true } }),
      this.prisma.category.findMany({ where: { erpExternalId: { not: null } }, select: { id: true, erpExternalId: true } }),
    ]);
    return {
      branchIds: new Map(branches.map((b) => [b.erpExternalId, b.id])),
      categoryIds: new Map(categories.map((c) => [c.erpExternalId as string, c.id])),
      brandIds: new Map<string, string>(),
    };
  }

  private async writeProducts(
    items: InbucoProduct[],
    invalid: number,
    context: Awaited<ReturnType<ErpSyncService['loadContext']>>,
  ): Promise<NonNullable<SyncSummary['products']>> {
    const result = {
      fetched: items.length + invalid, created: 0, updated: 0, archived: 0, reactivated: 0, stale: 0, invalid,
      skuConflicts: 0, unknownCategory: 0, unknownBranch: 0, brandsCreated: 0,
    };
    // INBUCO could repeat a product across pages: the latest `updatedAt` wins, so the batch never writes the same row twice.
    const latest = new Map<string, InbucoProduct>();
    for (const item of items) {
      const current = latest.get(item.id);
      if (!current || item.updatedAt >= current.updatedAt) latest.set(item.id, item);
    }
    const unique = [...latest.values()];
    for (let i = 0; i < unique.length; i += PRODUCT_BATCH) {
      const batch = unique.slice(i, i + PRODUCT_BATCH);
      await this.prisma.$transaction((tx) => this.writeProductBatch(tx, batch, context, result), TX_OPTIONS);
    }
    return result;
  }

  private async writeProductBatch(
    tx: Tx,
    batch: InbucoProduct[],
    context: Awaited<ReturnType<ErpSyncService['loadContext']>>,
    result: NonNullable<SyncSummary['products']>,
  ): Promise<void> {
    const syncedAt = this.now();
    const existing = await tx.product.findMany({
      where: { erpExternalId: { in: batch.map((p) => p.id) } },
      select: { id: true, erpExternalId: true, erpUpdatedAt: true, status: true, publishedAt: true, sku: true, barcode: true, brandId: true },
    });
    const existingByErpId = new Map(existing.map((p) => [p.erpExternalId, p]));
    const skus = batch.map((p) => p.sku).filter((s): s is string => Boolean(s));
    const holders = skus.length ? await tx.product.findMany({ where: { sku: { in: skus } }, select: { sku: true, erpExternalId: true } }) : [];
    const skuHolder = new Map(holders.map((p) => [p.sku as string, p.erpExternalId]));

    for (const product of batch) {
      const current = existingByErpId.get(product.id);
      const incomingUpdatedAt = new Date(product.updatedAt);
      if (current?.erpUpdatedAt && incomingUpdatedAt < current.erpUpdatedAt) {
        result.stale += 1;
        continue;
      }

      // A SKU is unique locally. If INBUCO gives two products the same SKU the later one keeps no SKU (its ERP id still identifies it).
      let sku: string | null = product.sku ?? null;
      if (sku) {
        const holder = skuHolder.get(sku);
        if (holder && holder !== product.id) {
          sku = null;
          result.skuConflicts += 1;
        } else skuHolder.set(sku, product.id);
      }

      const brandId = product.brand ? await this.resolveBrand(tx, product.brand, context, result) : null;
      const status = product.active ? ProductStatus.ACTIVE : ProductStatus.ARCHIVED;
      const fields = { ...mapProductFields(product), sku, brandId, status, erpSyncedAt: syncedAt };

      let productId: string;
      if (current) {
        productId = current.id;
        // Before the product row itself, in the order the dashboard locks them.
        const identity = changedIdentity(current, fields);
        if (identity.length > 0) {
          await this.intelligence.invalidateProductIds(
            [productId],
            { reason: `The ERP changed the ${identity.join(' and ')} of this product. Check that its ingredients and warnings still apply.`, actorId: null },
            tx,
          );
        }
        await tx.product.update({
          where: { id: current.id },
          data: { ...fields, ...(status === ProductStatus.ACTIVE && !current.publishedAt && { publishedAt: syncedAt }), deletedAt: null },
        });
        result.updated += 1;
        if (status === ProductStatus.ACTIVE && current.status !== ProductStatus.ACTIVE) result.reactivated += 1;
        if (status === ProductStatus.ARCHIVED && current.status !== ProductStatus.ARCHIVED) result.archived += 1;
      } else {
        productId = generateUuidV7();
        await tx.product.create({
          data: {
            id: productId,
            erpExternalId: product.id,
            slug: erpSlug(product.nameEn, 'product', product.id, 220),
            ...fields,
            ...(status === ProductStatus.ACTIVE && { publishedAt: syncedAt }),
          },
        });
        result.created += 1;
        if (status === ProductStatus.ARCHIVED) result.archived += 1;
      }

      // Category link (ERP supplies a single categoryId).
      await tx.productCategory.deleteMany({ where: { productId } });
      if (product.categoryId) {
        const categoryId = context.categoryIds.get(product.categoryId);
        if (categoryId) await tx.productCategory.create({ data: { productId, categoryId } });
        else result.unknownCategory += 1;
      }

      // The ERP image is the primary image (sortOrder 0).
      await tx.productImage.deleteMany({ where: { productId, sortOrder: 0 } });
      if (product.imageUrl) {
        await tx.productImage.create({
          data: { id: generateUuidV7(), productId, url: product.imageUrl, altText: fields.name.slice(0, 255), sortOrder: 0, isPrimary: true },
        });
      }

      result.unknownBranch += await this.applyStock(tx, productId, product.available, product.branches, context, syncedAt);
    }
  }

  /** Brands are derived data: found or created by normalised name, never by a separate API. */
  private async resolveBrand(
    tx: Tx,
    rawName: string,
    context: Awaited<ReturnType<ErpSyncService['loadContext']>>,
    result: { brandsCreated: number },
  ): Promise<string | null> {
    const name = cleanBrandName(rawName).slice(0, 100);
    const normalizedName = normalizeBrandName(name);
    if (!normalizedName) return null;
    const cached = context.brandIds.get(normalizedName);
    if (cached) return cached;

    let brand = await tx.brand.findUnique({ where: { normalizedName }, select: { id: true, isActive: true, deletedAt: true } });
    // `name` is unique too: a brand created before normalised names existed is adopted instead of duplicated.
    brand ??= await tx.brand.findFirst({ where: { name }, select: { id: true, isActive: true, deletedAt: true } });
    if (brand) {
      await tx.brand.update({ where: { id: brand.id }, data: { normalizedName, isActive: true, deletedAt: null } });
      context.brandIds.set(normalizedName, brand.id);
      return brand.id;
    }
    const baseSlug = slugify(name, 100) || 'brand';
    const slugTaken = await tx.brand.findUnique({ where: { slug: baseSlug }, select: { id: true } });
    const created = await tx.brand.create({
      data: { id: generateUuidV7(), name, normalizedName, slug: slugTaken ? `${baseSlug}-${shortHash(normalizedName)}`.slice(0, 120) : baseSlug },
      select: { id: true },
    });
    result.brandsCreated += 1;
    context.brandIds.set(normalizedName, created.id);
    return created.id;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Stock
  // ---------------------------------------------------------------------------------------------------------------

  /**
   * SETs INBUCO's quantities. `Inventory.reservedQuantity` is deliberately absent from both branches of the upsert so a
   * synchronisation can never restore quantities that are reserved for active orders.
   */
  private async applyStock(
    tx: Tx,
    productId: string,
    available: number,
    branches: { branchId: string; available: number }[],
    context: Awaited<ReturnType<ErpSyncService['loadContext']>>,
    syncedAt: Date,
  ): Promise<number> {
    await tx.inventory.upsert({
      where: { productId },
      create: { productId, erpAvailable: available, erpSyncedAt: syncedAt },
      update: { erpAvailable: available, erpSyncedAt: syncedAt },
    });
    let unknown = 0;
    const keep: string[] = [];
    for (const row of branches) {
      const branchId = context.branchIds.get(row.branchId);
      if (!branchId) {
        unknown += 1;
        continue;
      }
      keep.push(branchId);
      await tx.productBranchStock.upsert({
        where: { productId_branchId: { productId, branchId } },
        create: { productId, branchId, erpAvailable: row.available },
        update: { erpAvailable: row.available },
      });
    }
    await tx.productBranchStock.deleteMany({ where: { productId, branchId: { notIn: keep } } });
    return unknown;
  }

  private async writeStock(
    items: InbucoStockItem[],
    invalid: number,
    context: Awaited<ReturnType<ErpSyncService['loadContext']>>,
    /** stock.updated notification: INBUCO's sentAt. Rows already synced after it are stale and skipped. */
    sentAt?: Date,
  ): Promise<NonNullable<SyncSummary['stock']> & { stale?: number }> {
    const result = { fetched: items.length + invalid, updated: 0, unknownProducts: 0, unknownBranch: 0, invalid, stale: 0 };
    const latest = new Map(items.map((item) => [item.id, item]));
    const unique = [...latest.values()];
    for (let i = 0; i < unique.length; i += STOCK_BATCH) {
      const batch = unique.slice(i, i + STOCK_BATCH);
      const syncedAt = sentAt ?? this.now();
      await this.prisma.$transaction(async (tx) => {
        const products = await tx.product.findMany({
          where: { erpExternalId: { in: batch.map((s) => s.id) } },
          select: { id: true, erpExternalId: true, status: true },
        });
        const byErpId = new Map(products.map((p) => [p.erpExternalId, p]));
        const lastSynced = sentAt
          ? new Map((await tx.inventory.findMany({ where: { productId: { in: products.map((p) => p.id) } }, select: { productId: true, erpSyncedAt: true } }))
            .map((row) => [row.productId, row.erpSyncedAt]))
          : new Map<string, Date | null>();
        for (const item of batch) {
          const product = byErpId.get(item.id);
          if (!product) {
            result.unknownProducts += 1;
            continue;
          }
          const previous = lastSynced.get(product.id);
          if (sentAt && previous && previous > sentAt) {
            result.stale += 1; // a newer synchronisation or notification already wrote this product's stock
            continue;
          }
          // The stock endpoint owns price + quantities. `active` is honoured in the safe direction only (deactivate).
          await tx.product.update({
            where: { id: product.id },
            data: {
              erpPrice: item.price,
              regularPrice: item.price,
              erpSyncedAt: syncedAt,
              ...(!item.active && product.status === ProductStatus.ACTIVE && { status: ProductStatus.ARCHIVED }),
            },
          });
          result.unknownBranch += await this.applyStock(tx, product.id, item.available, item.branches, context, syncedAt);
          result.updated += 1;
        }
      }, TX_OPTIONS);
    }
    return result;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Deactivation of records missing from a COMPLETE full synchronisation
  // ---------------------------------------------------------------------------------------------------------------

  private async archiveMissing(
    seen: { products: Set<string>; branches: Set<string>; categories: Set<string> },
    summary: SyncSummary,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({ where: { status: { not: ProductStatus.ARCHIVED } }, select: { id: true, erpExternalId: true } });
      const missingProducts = products.filter((p) => !seen.products.has(p.erpExternalId)).map((p) => p.id);
      for (let i = 0; i < missingProducts.length; i += 1000) {
        await tx.product.updateMany({ where: { id: { in: missingProducts.slice(i, i + 1000) } }, data: { status: ProductStatus.ARCHIVED } });
      }
      if (summary.products) summary.products.archived += missingProducts.length;

      const branches = await tx.branch.findMany({ where: { isActive: true }, select: { id: true, erpExternalId: true } });
      const missingBranches = branches.filter((b) => !seen.branches.has(b.erpExternalId)).map((b) => b.id);
      if (missingBranches.length) await tx.branch.updateMany({ where: { id: { in: missingBranches } }, data: { isActive: false, isDefault: false } });
      if (summary.branches) summary.branches.deactivated = missingBranches.length;

      // Legacy categories without an ERP id are deactivated too: INBUCO owns the whole tree.
      const categories = await tx.category.findMany({ where: { isActive: true }, select: { id: true, erpExternalId: true } });
      const missingCategories = categories.filter((c) => !c.erpExternalId || !seen.categories.has(c.erpExternalId)).map((c) => c.id);
      if (missingCategories.length) await tx.category.updateMany({ where: { id: { in: missingCategories } }, data: { isActive: false } });
      if (summary.categories) summary.categories.deactivated = missingCategories.length;
    }, TX_OPTIONS);
  }
}

/**
 * What tells that a product may now be a different one. INBUCO sends no ingredient or formula data, so these identifiers
 * are the only signal it gives; a changed formula under the same barcode cannot be noticed here. An identifier that is
 * added or removed says nothing about the product, and price, stock, names and images never do.
 */
function changedIdentity(
  before: { barcode: string | null; sku: string | null; brandId: string | null },
  after: { barcode: string | null; sku: string | null; brandId: string | null },
): string[] {
  const names = { barcode: 'barcode', sku: 'SKU', brandId: 'brand' } as const;
  return (Object.keys(names) as Array<keyof typeof names>).filter((key) => before[key] && after[key] && before[key] !== after[key]).map((key) => names[key]);
}

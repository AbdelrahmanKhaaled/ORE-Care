import type { PrismaClient } from '@/database/prisma.js';

type Row = Record<string, unknown>;
type Where = Record<string, unknown> | undefined;

/** Defaults the real database would apply on create (only what the ERP synchronisation relies on). */
const DEFAULTS: Record<string, () => Row> = {
  product: () => ({ deletedAt: null, publishedAt: null, erpUpdatedAt: null, isFeatured: false }),
  brand: () => ({ isActive: true, deletedAt: null }),
  inventory: () => ({ reservedQuantity: 0, lowStockThreshold: 5 }),
  branch: () => ({ deletedAt: null }),
  category: () => ({ deletedAt: null, parentId: null }),
  erpSyncRun: () => ({ finishedAt: null, error: null, summary: null, triggeredBy: null }),
  erpWebhookEvent: () => ({ attempts: 1, receivedAt: new Date(), processedAt: null, error: null, result: null }),
};

const COMPOSITE_KEYS = ['productId_branchId'];

function matches(row: Row, where: Where): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (COMPOSITE_KEYS.includes(key)) return matches(row, condition as Row);
    const value = row[key];
    if (condition !== null && typeof condition === 'object' && !(condition instanceof Date)) {
      const c = condition as Record<string, unknown>;
      return Object.entries(c).every(([op, operand]) => {
        const left = value instanceof Date ? value.getTime() : value;
        const right = operand instanceof Date ? operand.getTime() : operand;
        switch (op) {
          case 'in': return (operand as unknown[]).includes(value);
          case 'notIn': return !(operand as unknown[]).includes(value);
          case 'not': return operand === null ? value !== null && value !== undefined : value !== operand;
          case 'gt': return (left as number) > (right as number);
          case 'lte': return (left as number) <= (right as number);
          default: throw new Error(`fake prisma: unsupported operator ${op}`);
        }
      });
    }
    return (value instanceof Date && condition instanceof Date ? value.getTime() === condition.getTime() : value === condition);
  });
}

/** Unique-key definitions, used by create/upsert to reject duplicates exactly like MySQL would. */
const UNIQUE: Record<string, string[][]> = {
  product: [['erpExternalId'], ['sku'], ['slug']],
  brand: [['name'], ['normalizedName'], ['slug']],
  category: [['erpExternalId'], ['slug']],
  branch: [['erpExternalId'], ['slug']],
  inventory: [['productId']],
  productBranchStock: [['productId', 'branchId']],
  productCategory: [['productId', 'categoryId']],
  productImage: [['productId', 'sortOrder']],
  erpStore: [['erpExternalId']],
  erpSyncCheckpoint: [['resource']],
  erpSyncRun: [['id']],
  erpWebhookEvent: [['id'], ['bodyHash']],
};

export interface FakeErpPrisma {
  prisma: PrismaClient;
  /** Every model table; unknown models read as []. */
  tables: Record<string, Row[]> & { [model: string]: Row[] };
  failNext(model: string, method: string, error?: Error, afterCalls?: number): void;
  seed(model: string, row: Row): Row;
}

export function createFakeErpPrisma(): FakeErpPrisma {
  const tables: Record<string, Row[]> = {};
  const failures: { model: string; method: string; error: Error; after: number }[] = [];
  const table = (model: string) => (tables[model] ??= []);

  const checkFailure = (model: string, method: string) => {
    const failure = failures.find((f) => f.model === model && f.method === method);
    if (!failure) return;
    if (failure.after > 0) { failure.after -= 1; return; }
    failures.splice(failures.indexOf(failure), 1);
    throw failure.error;
  };

  const assertUnique = (model: string, row: Row, ignore?: Row) => {
    for (const keys of UNIQUE[model] ?? []) {
      if (keys.some((k) => row[k] === null || row[k] === undefined)) continue;
      const clash = table(model).find((other) => other !== ignore && keys.every((k) => other[k] === row[k]));
      if (clash) throw new Error(`Unique constraint failed on ${model}(${keys.join(',')})`);
    }
  };

  const delegate = (model: string) => {
    const find = (where: Where) => table(model).find((row) => matches(row, where)) ?? null;
    const flat = (where: Where): Where => {
      if (!where) return where;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(where)) {
        if (COMPOSITE_KEYS.includes(k)) Object.assign(out, v as Row);
        else out[k] = v;
      }
      return out;
    };
    const create = (data: Row) => {
      const row = { ...(DEFAULTS[model]?.() ?? {}), ...data };
      assertUnique(model, row);
      table(model).push(row);
      return { ...row };
    };
    const update = (row: Row, data: Row) => {
      const next = { ...row, ...data };
      assertUnique(model, next, row);
      Object.assign(row, data);
      return { ...row };
    };
    return {
      findMany: async (args: { where?: Where; take?: number; orderBy?: Record<string, 'asc' | 'desc'> } = {}) => {
        checkFailure(model, 'findMany');
        let rows = table(model).filter((row) => matches(row, flat(args.where))).map((r) => ({ ...r }));
        if (args.orderBy) {
          const [key, dir] = Object.entries(args.orderBy)[0] as [string, 'asc' | 'desc'];
          rows = rows.sort((a, b) => (((a[key] as Date) > (b[key] as Date) ? 1 : -1) * (dir === 'desc' ? -1 : 1)));
        }
        return args.take ? rows.slice(0, args.take) : rows;
      },
      findFirst: async (args: { where?: Where; orderBy?: Record<string, 'asc' | 'desc'> } = {}) => {
        checkFailure(model, 'findFirst');
        const rows = (await (delegate(model).findMany as (a: unknown) => Promise<Row[]>)({ where: args.where, orderBy: args.orderBy }));
        return rows[0] ?? null;
      },
      findUnique: async (args: { where: Where }) => { checkFailure(model, 'findUnique'); const r = find(flat(args.where)); return r ? { ...r } : null; },
      count: async (args: { where?: Where } = {}) => table(model).filter((row) => matches(row, flat(args.where))).length,
      create: async (args: { data: Row }) => { checkFailure(model, 'create'); return create(args.data); },
      update: async (args: { where: Where; data: Row }) => {
        checkFailure(model, 'update');
        const row = find(flat(args.where));
        if (!row) throw new Error(`Record to update not found (${model})`);
        return update(row, args.data);
      },
      updateMany: async (args: { where?: Where; data: Row }) => {
        checkFailure(model, 'updateMany');
        const rows = table(model).filter((row) => matches(row, flat(args.where)));
        rows.forEach((row) => update(row, args.data));
        return { count: rows.length };
      },
      upsert: async (args: { where: Where; create: Row; update: Row }) => {
        checkFailure(model, 'upsert');
        const row = find(flat(args.where));
        return row ? update(row, args.update) : create(args.create);
      },
      deleteMany: async (args: { where?: Where } = {}) => {
        checkFailure(model, 'deleteMany');
        const keep = table(model).filter((row) => !matches(row, flat(args.where)));
        const count = table(model).length - keep.length;
        tables[model] = keep;
        return { count };
      },
    };
  };

  const models = ['product', 'brand', 'category', 'branch', 'productCategory', 'productImage', 'inventory',
    'productBranchStock', 'erpStore', 'erpSyncRun', 'erpSyncCheckpoint', 'erpWebhookEvent',
    'order', 'orderItem', 'orderPickup', 'loyaltyTransaction', 'loyaltyAccount', 'couponRedemption', 'coupon',
    'returnRequest', 'shipment', 'erpOrderSubmission', 'routineStep', 'cartItem'];
  const client: Record<string, unknown> = {};
  for (const model of models) client[model] = delegate(model);
  client.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
    const snapshot = Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]));
    try {
      return await fn(client);
    } catch (error) {
      for (const key of Object.keys(tables)) delete tables[key];
      Object.assign(tables, snapshot);
      throw error;
    }
  };

  return {
    prisma: client as unknown as PrismaClient,
    tables,
    failNext: (model, method, error = new Error('simulated database failure'), afterCalls = 0) => {
      failures.push({ model, method, error, after: afterCalls });
    },
    seed: (model, row) => { const created = { ...(DEFAULTS[model]?.() ?? {}), ...row }; table(model).push(created); return created; },
  };
}

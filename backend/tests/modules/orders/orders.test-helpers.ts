import { AsyncLocalStorage } from 'node:async_hooks';

import { vi } from 'vitest';

import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';

export type Role = 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface State {
  branches: Row[];
  pickups: Row[];
  erpSubmissions: Row[];
  webhookEvents: Row[];
  shipments: Row[];
  returns: Row[];
  returnHistory: Row[];
  refunds: Row[];
  refundRequests: Row[];
  refundRequestItems: Row[];
  refundRequestHistory: Row[];
  loyaltyAccounts: Row[];
  loyaltyTransactions: Row[];
  users: Row[];
  products: Row[];
  inventories: Row[];
  branchStocks: Row[];
  movements: Row[];
  carts: Row[];
  cartItems: Row[];
  cities: Row[];
  areas: Row[];
  addresses: Row[];
  orders: Row[];
  orderItems: Row[];
  deliveries: Row[];
  payments: Row[];
  statusHistory: Row[];
  notifications: Row[];
  orderReviews: Row[];
  productReviews: Row[];
  coupons: Row[];
  couponRedemptions: Row[];
  idempotencyRecords: Row[];
  appSettings: Row[];
  backgroundJobs: Row[];
  shipmentEvents: Row[];
  logestechsWebhookEvents: Row[];
  afterSalesEvidence: Row[];
}

const WHERE_OPERATORS = new Set(['lt', 'lte', 'gt', 'gte', 'not', 'contains', 'in', 'equals']);

/** Mirrors a Prisma field reference (`prisma.coupon.fields.x`): compares against another column. */
const fieldRef = (name: string) => ({ modelName: 'Coupon', name });
const isFieldRef = (value: unknown): value is { name: string } =>
  typeof value === 'object' && value !== null && 'modelName' in value && 'name' in value;

const comparable = (value: unknown): number | string =>
  value instanceof Date ? value.getTime() : typeof value === 'string' && Number.isNaN(Number(value)) ? value : Number(value);
const sameValue = (a: unknown, b: unknown) =>
  a instanceof Date || b instanceof Date ? comparable(a) === comparable(b) : (a ?? null) === (b ?? null);

function matchesOperators(row: Row, value: unknown, condition: Row): boolean {
  return Object.entries(condition).every(([op, raw]) => {
    const target = isFieldRef(raw) ? row[raw.name] : raw;
    const bothSet = value !== null && value !== undefined && target !== null && target !== undefined;
    switch (op) {
      case 'lt':
        return bothSet && comparable(value) < comparable(target);
      case 'lte':
        return bothSet && comparable(value) <= comparable(target);
      case 'gt':
        return bothSet && comparable(value) > comparable(target);
      case 'gte':
        return bothSet && comparable(value) >= comparable(target);
      case 'contains':
        return String(value ?? '').toLowerCase().includes(String(target).toLowerCase());
      case 'in':
        return (target as unknown[]).includes(value);
      case 'equals':
        return sameValue(value, target);
      case 'not':
        return typeof raw === 'object' && raw !== null && !(raw instanceof Date) && !isFieldRef(raw)
          ? !matchesOperators(row, value, raw as Row)
          : !sameValue(value, target);
      default:
        return true;
    }
  });
}

/** A small subset of Prisma `where` semantics: AND / OR / NOT, operators, relations and field references. */
export function matchesWhere(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === 'AND') return ([] as Row[]).concat(condition).every((w) => matchesWhere(row, w));
    if (key === 'OR') return (condition as Row[]).some((w) => matchesWhere(row, w));
    if (key === 'NOT') return !([] as Row[]).concat(condition).every((w) => matchesWhere(row, w));
    const value = row[key];
    if (condition === null || typeof condition !== 'object' || condition instanceof Date) {
      return sameValue(value, condition);
    }
    if (isFieldRef(condition)) return sameValue(value, row[condition.name]);
    if (Array.isArray(value)) {
      const { some, none, every } = condition as Row;
      return (
        (some === undefined || value.some((v: Row) => matchesWhere(v, some))) &&
        (none === undefined || !value.some((v: Row) => matchesWhere(v, none))) &&
        (every === undefined || value.every((v: Row) => matchesWhere(v, every)))
      );
    }
    if (Object.keys(condition).some((op) => WHERE_OPERATORS.has(op))) {
      return matchesOperators(row, value, condition as Row);
    }
    return value !== null && value !== undefined && matchesWhere(value as Row, condition as Row);
  });
}

function applyUpdate(row: Row, data: Row): void {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (typeof value === 'object' && value !== null && ('increment' in value || 'decrement' in value)) {
      row[key] = (row[key] ?? 0) + (value.increment ?? 0) - (value.decrement ?? 0);
    } else {
      row[key] = value;
    }
  }
}

const uniqueViolation = (constraint: string) =>
  Object.assign(new Error(`Unique constraint failed on ${constraint}`), { code: 'P2002' });

export function createInMemoryOrdersPrisma() {
  const state: State = {
    branches: [], pickups: [], erpSubmissions: [], webhookEvents: [], shipments: [], returns: [], returnHistory: [], refunds: [], refundRequests: [], refundRequestItems: [], refundRequestHistory: [],
    loyaltyAccounts: [],
    loyaltyTransactions: [],
    users: [],
    products: [],
    inventories: [],
    branchStocks: [],
    movements: [],
    carts: [],
    cartItems: [],
    cities: [],
    areas: [],
    addresses: [],
    orders: [],
    orderItems: [],
    deliveries: [],
    payments: [],
    statusHistory: [],
    notifications: [],
    orderReviews: [],
    productReviews: [],
    coupons: [],
    couponRedemptions: [],
    idempotencyRecords: [],
    appSettings: [],
    backgroundJobs: [],
    shipmentEvents: [],
    logestechsWebhookEvents: [],
    afterSalesEvidence: [],
  };
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 8, 28, 12, 0, 0) + clock++ * 1000);

  const snapshot = () =>
    Object.fromEntries(
      Object.entries(state).map(([key, rows]) => [key, (rows as Row[]).map((row) => ({ ...row }))]),
    ) as unknown as State;
  const restore = (saved: State) => {
    for (const key of Object.keys(state) as (keyof State)[]) {
      state[key].splice(0, state[key].length, ...saved[key]);
    }
  };

  const byId = (rows: Row[], id: string) => rows.find((r) => r.id === id);

  /** Lines of a cart as `cartItemDetailSelect` returns them, oldest first. */
  const cartLinesOf = (cartId: string) =>
    state.cartItems
      .filter((i) => i.cartId === cartId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((item) => {
        const product = byId(state.products, item.productId) as Row;
        const inventory = state.inventories.find((inv) => inv.productId === product.id);
        return {
          id: item.id,
          productId: item.productId,
          quantity: item.quantity,
          product: {
            id: product.id,
            name: product.name,
            slug: `slug-${product.id.slice(-6)}`,
            sku: product.sku,
            sizeValue: product.sizeValue,
            sizeUnit: product.sizeUnit,
            regularPrice: product.regularPrice,
            salePrice: product.salePrice ?? null,
            compareAtPrice: product.compareAtPrice ?? null,
            status: product.status,
            deletedAt: product.deletedAt,
            inventory: inventory
              ? { erpAvailable: inventory.erpAvailable, reservedQuantity: inventory.reservedQuantity }
              : null,
            brand: product.brandName === null ? null : { id: 'brand-1', name: product.brandName, slug: 'ore-labs' },
            images: [{ url: product.imageUrl }],
          },
        };
      });

  /** Carts matching an admin `where` (relations `items` and `user` joined), in the admin select shape. */
  const abandonedCartRows = (where: Row) =>
    state.carts
      .map((cart) => ({
        cart,
        joined: {
          ...cart,
          lastActivityAt: cart.lastActivityAt ?? null,
          items: state.cartItems.filter((i) => i.cartId === cart.id),
          user: byId(state.users, cart.userId) as Row,
        },
      }))
      .filter(({ joined }) => matchesWhere(joined, where))
      .map(({ cart, joined }) => ({
        id: cart.id,
        couponId: cart.couponId ?? null,
        lastActivityAt: joined.lastActivityAt,
        user: {
          id: joined.user.id,
          fullName: joined.user.fullName,
          phoneE164: joined.user.phoneE164,
          email: joined.user.email,
        },
        items: cartLinesOf(cart.id),
      }));

  const toOrderDetail = (order: Row) => ({
    receivedAt: null, receiptConfirmedAt: null, autoCompleteDueAt: null, finalizedAt: null, completionSource: null, deliveryEventRef: null,
    codFee: '0.00',
    loyaltyPointsRedeemed: 0,
    loyaltyDiscountAmount: '0.00',
    couponId: null,
    couponCode: null,
    ...order,
    pickup: (() => {
      const pickup = state.pickups.find((entry) => entry.orderId === order.id);
      if (!pickup) return null;
      const branch = state.branches.find((b) => b.id === pickup.branchId);
      return { ...pickup, branch: branch ? { id: branch.id, name: branch.name, addressLine: branch.addressLine ?? null, district: branch.district ?? null,
        city: branch.city ?? null, phone: branch.phone ?? null } : null };
    })(),
    refundRequests: state.refundRequests.filter((r) => r.orderId === order.id).map((r) => ({
      id: r.id, status: r.status, requestType: r.requestType ?? 'REFUND', requestedAmount: r.requestedAmount, approvedAmount: r.approvedAmount ?? null,
      items: state.refundRequestItems.filter((i) => i.refundRequestId === r.id).map((i) => ({ orderItemId: i.orderItemId, quantity: i.quantity })) })),
    erpSubmission: state.erpSubmissions.find((entry) => entry.orderId === order.id) ?? null,
    shipment: state.shipments.find((entry) => entry.orderId === order.id) ?? null,
    returnRequest: state.returns.find((entry) => entry.orderId === order.id) ?? null,
    couponRedemption: (() => {
      const redemption = state.couponRedemptions.find((r) => r.orderId === order.id);
      return redemption ? { discountAmount: redemption.discountAmount } : null;
    })(),
    user: { email: byId(state.users, order.userId)?.email ?? null },
    loyaltyTransactions: state.loyaltyTransactions
      .filter((t) => t.orderId === order.id && t.type === 'EARN')
      .map((t) => ({ pointsDelta: t.pointsDelta })),
    items: state.orderItems
      .filter((i) => i.orderId === order.id)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((i): Row => {
        const review = state.productReviews.find((r) => r.orderItemId === i.id);
        const product = i.productId ? state.products.find((p) => p.id === i.productId) : undefined;
        return {
          ...i,
          product: product ? { erpExternalId: product.erpExternalId } : null,
          productReview: review ? { rating: review.rating, comment: review.comment, createdAt: review.createdAt } : null,
        };
      }),
    delivery: state.deliveries.find((d) => d.orderId === order.id) ?? null,
    payments: state.payments
      .filter((p) => p.orderId === order.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 1)
      .map((p) => ({ id: p.id, method: p.method, status: p.status, amount: p.amount, paidAt: p.paidAt })),
    statusHistory: state.statusHistory
      .filter((h) => h.orderId === order.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((h) => ({ eventType: 'STATUS_CHANGED', customerVisible: true, internalNote: null, source: null, actorType: null, reasonCode: null,
        providerEventId: null, correlationId: null, relatedRequestId: null, metadata: null, changedBy: null, ...h, note: h.note ?? null })),
    orderReview: (() => {
      const review = state.orderReviews.find((r) => r.orderId === order.id);
      return review ? { rating: review.rating, comment: review.comment, createdAt: review.createdAt } : null;
    })(),
  });

  const filterNotifications = (where: Row) =>
    state.notifications.filter(
      (n) =>
        n.userId === where.userId &&
        (where.readAt === undefined || (where.readAt === null ? n.readAt === null : n.readAt !== null)) &&
        (where.type === undefined || n.type === where.type),
    );

  const filterOrders = (where: Row) =>
    state.orders.filter(
      (o) =>
        (where.userId === undefined || o.userId === where.userId) &&
        (where.fulfillmentType === undefined || o.fulfillmentType === where.fulfillmentType) &&
        (where.status === undefined ||
          (typeof where.status === 'object' ? where.status.in.includes(o.status) : o.status === where.status)),
    );

  const contains = (value: string | null | undefined, needle: string) => (value ?? '').includes(needle);
  const loyaltyUser = (userId: string) => byId(state.users, userId) as Row;
  const loyaltyOrder = (orderId: string | null) => (orderId ? byId(state.orders, orderId) : undefined);

  const filterLoyalty = (where: Row) =>
    state.loyaltyTransactions.filter((t) => {
      if (where.userId !== undefined && t.userId !== where.userId) return false;
      if (where.orderId !== undefined && t.orderId !== where.orderId) return false;
      if (where.type !== undefined && t.type !== where.type) return false;
      if (where.createdAt?.gte && t.createdAt < where.createdAt.gte) return false;
      if (where.createdAt?.lte && t.createdAt > where.createdAt.lte) return false;
      if (where.OR) {
        const user = loyaltyUser(t.userId);
        const order = loyaltyOrder(t.orderId);
        const term = where.OR[0].user.fullName.contains as string;
        return (
          contains(user.fullName, term) ||
          contains(user.phoneE164, term) ||
          contains(user.email, term) ||
          contains(order?.orderNumber, term)
        );
      }
      return true;
    });

  const toLoyaltyRow = (t: Row) => {
    const user = loyaltyUser(t.userId);
    const order = loyaltyOrder(t.orderId);
    const reversed = t.reversedTransactionId ? byId(state.loyaltyTransactions, t.reversedTransactionId) : undefined;
    return {
      ...t,
      order: order ? { id: order.id, orderNumber: order.orderNumber } : null,
      reversedTransaction: reversed ? { type: reversed.type } : null,
      user: { id: user.id, fullName: user.fullName, phoneE164: user.phoneE164, email: user.email },
    };
  };

  const filterCustomers = (where: Row) =>
    state.users.filter((u) => {
      if (where.id !== undefined && u.id !== where.id) return false;
      if (where.role !== undefined && u.role !== where.role) return false;
      if (where.deletedAt === null && u.deletedAt !== null) return false;
      if (where.OR) {
        const term = where.OR[0].fullName.contains as string;
        return contains(u.fullName, term) || contains(u.phoneE164, term) || contains(u.email, term);
      }
      return true;
    });
  const balanceOf = (userId: string) => state.loyaltyAccounts.find((a) => a.userId === userId)?.balance;
  const toCustomerRow = (u: Row) => {
    const balance = balanceOf(u.id);
    return {
      id: u.id,
      fullName: u.fullName,
      phoneE164: u.phoneE164,
      email: u.email,
      loyaltyAccount: balance === undefined ? null : { balance },
    };
  };

  const grants: Array<{ userId: string; code: string }> = [];
  const auditLogs: Row[] = [];
  const auditControl = { fail: false };

  const simpleStore = (rows: Row[], defaults: Row = {}) => ({
    findFirst: vi.fn(async ({ where }) => rows.find((row) => matchesWhere(row, where)) ?? null),
    findUnique: vi.fn(async ({ where }) => rows.find((row) => matchesWhere(row, where)) ?? null),
    findMany: vi.fn(async ({ where, skip = 0, take = 100 }) => rows.filter((row) => matchesWhere(row, where)).slice(skip, skip + take)),
    count: vi.fn(async ({ where } = {}) => rows.filter((row) => matchesWhere(row, where)).length),
    create: vi.fn(async ({ data }) => {
      if (rows.some((row) => row.orderId && row.orderId === data.orderId)) throw uniqueViolation('order_id');
      const row = { createdAt: tick(), ...defaults, ...data }; rows.push(row); return row;
    }),
    upsert: vi.fn(async ({ where, create, update }) => {
      const found = rows.find((row) => matchesWhere(row, where));
      if (found) { applyUpdate(found, update); return found; }
      const row = { createdAt: tick(), ...defaults, ...create }; rows.push(row); return row;
    }),
    update: vi.fn(async ({ where, data }) => {
      const row = rows.find((entry) => matchesWhere(entry, where));
      if (!row) throw new Error('Not found'); applyUpdate(row, data); return row;
    }),
    updateMany: vi.fn(async ({ where, data }) => {
      const found = rows.filter((row) => matchesWhere(row, where)); found.forEach((row) => applyUpdate(row, data)); return { count: found.length };
    }),
  });

  const returnDetail = (r: Row) => {
    const order = byId(state.orders, r.orderId) as Row;
    return {
      ...r,
      order: { id: order.id, orderNumber: order.orderNumber, userId: order.userId, customerName: order.customerName ?? null, customerPhone: order.customerPhone ?? null,
        status: order.status, currency: order.currency ?? 'SAR', totalAmount: order.totalAmount, completedAt: order.completedAt ?? null, items: [] },
      shipment: state.shipments.find((x) => x.id === r.shipmentId) ?? null,
      history: state.returnHistory.filter((h) => h.returnRequestId === r.id).sort((a, b) => a.createdAt - b.createdAt)
        .map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, changedBy: h.changedBy, createdAt: h.createdAt })),
      refund: state.refunds.find((f) => f.returnRequestId === r.id) ?? null,
    };
  };
  const refundRequestDetail = (r: Row) => {
    const order = byId(state.orders, r.orderId) as Row;
    return {
      ...r,
      order: { id: order.id, orderNumber: order.orderNumber, userId: order.userId, customerName: order.customerName ?? null, customerPhone: order.customerPhone ?? null,
        status: order.status, fulfillmentType: order.fulfillmentType ?? 'DELIVERY', currency: order.currency ?? 'SAR', totalAmount: order.totalAmount },
      items: state.refundRequestItems.filter((i) => i.refundRequestId === r.id).map((i) => {
        const item = byId(state.orderItems, i.orderItemId) as Row;
        return { ...i, orderItem: { productName: item.productName, brandName: item.brandName ?? '', sku: item.sku ?? '', sizeLabel: item.sizeLabel ?? null, imageUrl: item.imageUrl ?? null } };
      }),
      history: state.refundRequestHistory.filter((h) => h.refundRequestId === r.id).sort((a, b) => a.createdAt - b.createdAt)
        .map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, note: h.note, changedBy: h.changedBy, createdAt: h.createdAt })),
      evidence: state.afterSalesEvidence.filter((e) => e.refundRequestId === r.id).map((e) => ({ id: e.id, mimeType: e.mimeType, sizeBytes: e.sizeBytes, createdAt: e.createdAt })),
    };
  };
  const refundDetail = (f: Row) => {
    const order = byId(state.orders, f.orderId) as Row;
    const ret = state.returns.find((r) => r.id === f.returnRequestId);
    return { ...f, order: { id: order.id, orderNumber: order.orderNumber, userId: order.userId, customerName: order.customerName ?? null },
      returnRequest: ret ? { id: ret.id, status: ret.status, reasonCode: ret.reasonCode, resolution: ret.resolution } : null };
  };

  /** `app_settings` rows as the settings repository selects them (JSON value cloned like a database round trip). */
  const settingView = (row: Row) => {
    const user = row.updatedBy ? byId(state.users, row.updatedBy) : undefined;
    return {
      key: row.key,
      value: JSON.parse(JSON.stringify(row.value)),
      updatedAt: row.updatedAt,
      updatedByUser: user ? { id: user.id, fullName: user.fullName } : null,
    };
  };

  const transactionContext = new AsyncLocalStorage<boolean>();
  let transactionQueue: Promise<void> = Promise.resolve();

  /** Store without a unique order_id (event logs), with optional unique columns. */
  const logStore = (rows: Row[], defaults: Row = {}, unique: string[] = []) => ({
    findFirst: vi.fn(async ({ where } = {}) => rows.find((row) => matchesWhere(row, where)) ?? null),
    findUnique: vi.fn(async ({ where }) => rows.find((row) => matchesWhere(row, where)) ?? null),
    // Honors `select` like Prisma (a selected subset never leaks other columns).
    findMany: vi.fn(async ({ where, skip = 0, take = 100, select }: { where?: Row; skip?: number; take?: number; select?: Record<string, boolean> } = {}) =>
      rows.filter((row) => matchesWhere(row, where)).slice(skip, skip + take)
        .map((row) => (select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key] ?? null])) : row))),
    count: vi.fn(async ({ where } = {}) => rows.filter((row) => matchesWhere(row, where)).length),
    create: vi.fn(async ({ data }) => {
      for (const key of unique) if (data[key] !== null && data[key] !== undefined && rows.some((row) => row[key] === data[key])) throw uniqueViolation(key);
      const now = tick();
      const row = { createdAt: now, updatedAt: now, ...defaults, ...data }; rows.push(row); return row;
    }),
    update: vi.fn(async ({ where, data }) => {
      const row = rows.find((entry) => matchesWhere(entry, where));
      if (!row) throw new Error('Not found'); applyUpdate(row, data); row.updatedAt = tick(); return row;
    }),
    updateMany: vi.fn(async ({ where, data }) => {
      const found = rows.filter((row) => matchesWhere(row, where)); found.forEach((row) => { applyUpdate(row, data); row.updatedAt = tick(); });
      return { count: found.length };
    }),
  });
  const jobStore = logStore(state.backgroundJobs, { result: null, lastError: null, lockedBy: null, lockedUntil: null, completedAt: null }, ['dedupeKey', 'id']);

  const mockPrisma = {
    grants,
    backgroundJob: {
      ...jobStore,
      /** INSERT ... ON DUPLICATE KEY: an existing dedupe key is returned untouched (`update: {}`). */
      upsert: vi.fn(async ({ where, create }) => {
        const found = state.backgroundJobs.find((row) => row.dedupeKey === where.dedupeKey);
        if (found) return found;
        return jobStore.create({ data: create });
      }),
      findMany: vi.fn(async ({ where, skip = 0, take = 100 } = {}) =>
        state.backgroundJobs.filter((row) => matchesWhere(row, where)).sort((a, b) => a.runAt - b.runAt).slice(skip, skip + take).map((row) => ({ ...row }))),
      findUnique: vi.fn(async ({ where }) => { const row = state.backgroundJobs.find((r) => matchesWhere(r, where)); return row ? { ...row } : null; }),
    },
    shipmentEvent: logStore(state.shipmentEvents, { providerEventId: null, webhookEventId: null, occurredAt: null }),
    logestechsWebhookEvent: logStore(state.logestechsWebhookEvents, { status: 'RECEIVED', attempts: 1, shipmentId: null, orderId: null, error: null, processedAt: null }, ['bodyHash']),
    afterSalesEvidence: logStore(state.afterSalesEvidence, { refundRequestId: null }),
    branch: simpleStore(state.branches),
    orderPickup: simpleStore(state.pickups, { estimatedReadyAt: null, readyAt: null, pickedUpAt: null }),
    erpOrderSubmission: simpleStore(state.erpSubmissions, { status: "PENDING", attempts: 0, lastError: null, acceptedAt: null }),
    shipment: simpleStore(state.shipments, { createAttempts: 0 }),
    erpWebhookEvent: simpleStore(state.webhookEvents, { attempts: 1, processedAt: null, error: null, result: null }),
    auditLogs,
    auditControl,
    adminAuditLog: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        if (auditControl.fail) throw new Error('audit store unavailable');
        auditLogs.push(data);
        return data;
      }),
    },
    appSetting: {
      findUnique: vi.fn(async ({ where }: { where: Row }) => {
        const row = state.appSettings.find((entry) => entry.key === where.key);
        return row ? settingView(row) : null;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const rows = state.appSettings.filter((entry) => entry.key === where.key);
        rows.forEach((row) => Object.assign(row, data, { updatedAt: tick() }));
        return { count: rows.length };
      }),
      upsert: vi.fn(async ({ where, create, update }: { where: Row; create: Row; update: Row }) => {
        const existing = state.appSettings.find((entry) => entry.key === where.key);
        if (existing) {
          Object.assign(existing, JSON.parse(JSON.stringify(update)), { updatedAt: tick() });
          return settingView(existing);
        }
        const row: Row = { ...JSON.parse(JSON.stringify(create)), updatedAt: tick() };
        state.appSettings.push(row);
        return settingView(row);
      }),
    },
    adminPermission: {
      findFirst: vi.fn(async ({ where }) =>
        grants.some((g) => g.userId === where.userId && g.code === where.permission.code) ? { id: 'grant' } : null,
      ),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    // Transactions run one at a time (a nested call joins its parent), which models InnoDB: a second transaction that
    // inserts an already-claimed unique key waits for the first to commit or roll back before it can fail or proceed.
    $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => {
      if (transactionContext.getStore()) return callback(mockPrisma);
      const previous = transactionQueue;
      let release!: () => void;
      transactionQueue = new Promise<void>((resolve) => { release = resolve; });
      await previous;
      const saved = snapshot();
      try {
        return await transactionContext.run(true, () => callback(mockPrisma));
      } catch (error) {
        restore(saved);
        throw error;
      } finally {
        release();
      }
    }),
    user: {
      findUnique: vi.fn(async ({ where }) => byId(state.users, where.id) ?? null),
      findFirst: vi.fn(async ({ where }) => {
        const user = filterCustomers(where)[0];
        return user ? toCustomerRow(user) : null;
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        filterCustomers(where)
          .sort((a, b) => (balanceOf(b.id) ?? -1) - (balanceOf(a.id) ?? -1) || b.id.localeCompare(a.id))
          .slice(skip, skip + take)
          .map(toCustomerRow),
      ),
      count: vi.fn(async ({ where }) => filterCustomers(where).length),
    },
    cart: {
      upsert: vi.fn(async ({ where, create }) => {
        const cart: Row = state.carts.find((c) => c.userId === where.userId) ?? { couponId: null, ...create };
        if (!state.carts.includes(cart)) state.carts.push(cart);
        return { id: cart.id, userId: cart.userId, couponId: cart.couponId ?? null };
      }),
      /** One statement with an optional nested line write: checked first, then applied as a whole. */
      update: vi.fn(async ({ where, data }) => {
        const cart = byId(state.carts, where.id);
        if (!cart) throw Object.assign(new Error('Record to update not found'), { code: 'P2025' });
        const { items, ...fields } = data;
        const target = items?.update
          ? state.cartItems.find((i) => i.id === items.update.where.id && i.cartId === cart.id)
          : undefined;
        if (items?.update && !target) throw Object.assign(new Error('Record to update not found'), { code: 'P2025' });
        if (items?.create && state.cartItems.some((i) => i.cartId === cart.id && i.productId === items.create.productId)) {
          throw uniqueViolation('uq_cart_items_cart_product');
        }
        if (items?.create) {
          state.cartItems.push({ createdAt: new Date(Date.now() + state.cartItems.length), ...items.create, cartId: cart.id });
        }
        if (target) Object.assign(target, items.update.data);
        applyUpdate(cart, fields);
        return { id: cart.id };
      }),
      /** Admin abandoned-cart queries: carts joined to their user and display-ready lines. */
      findMany: vi.fn(async ({ where, orderBy, skip, take }) => {
        const rows = abandonedCartRows(where);
        const [{ lastActivityAt: direction = 'desc' } = {}] = (orderBy ?? []) as Row[];
        rows.sort((a, b) => {
          const byTime = (a.lastActivityAt?.getTime() ?? 0) - (b.lastActivityAt?.getTime() ?? 0) || a.id.localeCompare(b.id);
          return direction === 'asc' ? byTime : -byTime;
        });
        return rows.slice(skip ?? 0, (skip ?? 0) + (take ?? rows.length));
      }),
      count: vi.fn(async ({ where }) => abandonedCartRows(where).length),
      findFirst: vi.fn(async ({ where }) => abandonedCartRows(where)[0] ?? null),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.carts.filter((c) => matchesWhere({ couponId: null, ...c }, where));
        rows.forEach((c) => applyUpdate(c, data));
        return { count: rows.length };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const cart = state.carts.find((c) => c.userId === where.userId);
        if (!cart) return null;
        const coupon = cart.couponId ? byId(state.coupons, cart.couponId) : undefined;
        return {
          id: cart.id,
          userId: cart.userId,
          couponId: cart.couponId ?? null,
          coupon: coupon ? { code: coupon.code } : null,
          items: state.cartItems
            .filter((i) => i.cartId === cart.id)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
            .map((item) => {
              const product = byId(state.products, item.productId) as Row;
              const inventory = state.inventories.find((inv) => inv.productId === product.id);
              return {
                id: item.id,
                quantity: item.quantity,
                product: {
                  id: product.id,
                  name: product.name,
                  sku: product.sku,
                  erpExternalId: product.erpExternalId,
                  sizeValue: product.sizeValue,
                  sizeUnit: product.sizeUnit,
                  regularPrice: product.regularPrice,
                  salePrice: product.salePrice ?? null,
                  compareAtPrice: product.compareAtPrice ?? null,
                  status: product.status,
                  deletedAt: product.deletedAt,
                  keyIngredient: product.keyIngredient,
                  inventory: inventory
                    ? { erpAvailable: inventory.erpAvailable, reservedQuantity: inventory.reservedQuantity }
                    : null,
                  brand: product.brandName === null ? null : { name: product.brandName },
                  images: [{ url: product.imageUrl }],
                },
              };
            }),
        };
      }),
    },
    cartItem: {
      findUnique: vi.fn(async ({ where }) => {
        if (where.id) {
          const item = byId(state.cartItems, where.id);
          const cart = item ? byId(state.carts, item.cartId) : undefined;
          return item ? { ...item, cart: { userId: cart?.userId } } : null;
        }
        const { cartId, productId } = where.cartId_productId;
        const item = state.cartItems.find((i) => i.cartId === cartId && i.productId === productId);
        return item ? { id: item.id, quantity: item.quantity } : null;
      }),
      delete: vi.fn(async ({ where }) => {
        const index = state.cartItems.findIndex((i) => i.id === where.id);
        if (index === -1) throw Object.assign(new Error('Record to delete does not exist'), { code: 'P2025' });
        return state.cartItems.splice(index, 1)[0];
      }),
      create: vi.fn(async ({ data }) => {
        state.cartItems.push({ createdAt: new Date(Date.now() + state.cartItems.length), ...data });
        return { id: data.id };
      }),
      update: vi.fn(async ({ where, data }) => {
        const item = byId(state.cartItems, where.id) as Row;
        Object.assign(item, data);
        return { id: item.id };
      }),
      /** The cart module's display query. */
      findMany: vi.fn(async ({ where }) => cartLinesOf(where.cartId)),
      deleteMany: vi.fn(async ({ where }) => {
        const before = state.cartItems.length;
        const remaining = state.cartItems.filter(
          (i) => !(i.cartId === where.cartId && (where.id === undefined || where.id.in.includes(i.id))),
        );
        state.cartItems.splice(0, state.cartItems.length, ...remaining);
        return { count: before - remaining.length };
      }),
    },
    address: {
      findUnique: vi.fn(async ({ where }) => {
        const address = byId(state.addresses, where.id);
        if (!address) return null;
        const area = byId(state.areas, address.areaId) as Row;
        const city = byId(state.cities, area.cityId) as Row;
        return {
          ...address,
          area: {
            name: area.name,
            isActive: area.isActive,
            isDeliverable: area.isDeliverable,
            city: { name: city.name, isActive: city.isActive },
          },
        };
      }),
    },
    order: {
      create: vi.fn(async ({ data }) => {
        const now = tick();
        state.orders.push({
          completedAt: null,
          cancelledAt: null,
          cancelReason: null,
          placedAt: now,
          createdAt: now,
          ...data,
        });
        return { id: data.id };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const order = byId(state.orders, where.id);
        return order ? toOrderDetail(order) : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }) => {
        const order = byId(state.orders, where.id);
        if (!order) throw new Error("Not found");
        return { ...order };
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        filterOrders(where)
          .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime())
          .slice(skip, skip + take)
          .map((o) => {
            const detail = toOrderDetail(o);
            return {
              id: o.id,
              orderNumber: o.orderNumber,
              status: o.status,
              fulfillmentType: o.fulfillmentType,
              totalAmount: o.totalAmount,
              currency: o.currency,
              placedAt: o.placedAt,
              customerName: o.customerName,
              customerPhone: o.customerPhone,
              payments: detail.payments.map((p) => ({ method: p.method, status: p.status })),
              _count: { items: detail.items.length },
              items: detail.items.slice(0, 3).map((i) => ({ productName: i.productName, imageUrl: i.imageUrl })),
            };
          }),
      ),
      count: vi.fn(async ({ where }) => filterOrders(where).length),
      updateMany: vi.fn(async ({ where, data }) => {
        const order = state.orders.find((o) => matchesWhere({ receivedAt: null, finalizedAt: null, autoCompleteDueAt: null, ...o }, where));
        if (!order) return { count: 0 };
        Object.assign(order, data);
        return { count: 1 };
      }),
    },
    orderItem: {
      createMany: vi.fn(async ({ data }) => {
        state.orderItems.push(...data.map((d: Row) => ({ ...d })));
        return { count: data.length };
      }),
    },
    orderReview: {
      create: vi.fn(async ({ data }) => {
        if (state.orderReviews.some((r) => r.orderId === data.orderId)) {
          throw Object.assign(new Error('Unique constraint failed on uq_order_reviews_order_id'), { code: 'P2002' });
        }
        state.orderReviews.push({ createdAt: tick(), ...data });
        return { id: data.id };
      }),
    },
    productReview: {
      findUnique: vi.fn(async ({ where }) => {
        const { userId, productId } = where.userId_productId;
        const review = state.productReviews.find((r) => r.userId === userId && r.productId === productId);
        return review ? { id: review.id } : null;
      }),
      create: vi.fn(async ({ data }) => {
        if (state.productReviews.some((r) => r.userId === data.userId && r.productId === data.productId)) {
          throw uniqueViolation('uq_product_reviews_user_product');
        }
        state.productReviews.push({ status: 'PUBLISHED', createdAt: tick(), ...data });
        return { id: data.id };
      }),
      deleteMany: vi.fn(async ({ where }) => {
        const before = state.productReviews.length;
        const kept = state.productReviews.filter((r) => !(r.userId === where.userId && r.productId === where.productId));
        state.productReviews.splice(0, before, ...kept);
        return { count: before - kept.length };
      }),
      groupBy: vi.fn(async ({ where }) => {
        const counts = new Map<number, number>();
        for (const review of state.productReviews) {
          if (review.productId !== where.productId || review.status !== where.status) continue;
          counts.set(review.rating, (counts.get(review.rating) ?? 0) + 1);
        }
        return [...counts].map(([rating, count]) => ({ rating, _count: { _all: count } }));
      }),
    },
    product: {
      findUnique: vi.fn(async ({ where }) => {
        const product = byId(state.products, where.id);
        if (!product) return null;
        const inventory = state.inventories.find((inv) => inv.productId === product.id);
        return { id: product.id, name: product.name, status: product.status, deletedAt: product.deletedAt, regularPrice: product.regularPrice,
          salePrice: product.salePrice ?? null, compareAtPrice: product.compareAtPrice ?? null,
          inventory: inventory ? { erpAvailable: inventory.erpAvailable, reservedQuantity: inventory.reservedQuantity } : null };
      }),
      update: vi.fn(async ({ where, data }) => {
        const product = byId(state.products, where.id) as Row;
        Object.assign(product, data);
        return { id: product.id };
      }),
    },
    orderDelivery: {
      create: vi.fn(async ({ data }) => {
        state.deliveries.push({ dispatchedAt: null, deliveredAt: null, ...data });
        return { orderId: data.orderId };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.deliveries.filter((d) => d.orderId === where.orderId);
        rows.forEach((d) => Object.assign(d, data));
        return { count: rows.length };
      }),
    },
    payment: {
      create: vi.fn(async ({ data }) => {
        state.payments.push({ paidAt: null, collectedBy: null, createdAt: tick(), ...data });
        return { id: data.id };
      }),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.payments.filter((p) => (where.orderId === undefined || p.orderId === where.orderId) && (where.id === undefined || p.id === where.id) && p.status === where.status);
        rows.forEach((p) => Object.assign(p, data));
        return { count: rows.length };
      }),
    },
    orderStatusHistory: {
      create: vi.fn(async ({ data }) => {
        if (data.dedupeKey && state.statusHistory.some((h) => h.dedupeKey === data.dedupeKey)) throw uniqueViolation('uq_osh_dedupe_key');
        state.statusHistory.push({ note: null, changedBy: null, createdAt: tick(), ...data });
        return { id: data.id };
      }),
      findFirst: vi.fn(async ({ where }) => state.statusHistory.find((h) => matchesWhere(h, where)) ?? null),
      findMany: vi.fn(async ({ where } = {}) => state.statusHistory.filter((h) => matchesWhere(h, where))),
    },
    notification: {
      create: vi.fn(async ({ data }) => {
        if (byId(state.notifications, data.id)) {
          throw Object.assign(new Error('Unique constraint failed on the constraint: `PRIMARY`'), { code: 'P2002' });
        }
        const row = { data: null, readAt: null, createdAt: tick(), ...data };
        state.notifications.push(row);
        return { ...row };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const row = byId(state.notifications, where.id);
        return row ? { ...row } : null;
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        filterNotifications(where)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(skip, skip + take)
          .map((n) => ({ ...n })),
      ),
      count: vi.fn(async ({ where }) => filterNotifications(where).length),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = filterNotifications(where).filter((n) => where.id === undefined || n.id === where.id);
        rows.forEach((n) => Object.assign(n, data));
        return { count: rows.length };
      }),
    },
    inventory: {
      findUnique: vi.fn(async ({ where }) => {
        const inv = state.inventories.find((i) => i.productId === where.productId);
        return inv ? { ...inv } : null;
      }),
      findMany: vi.fn(async ({ where }) =>
        state.inventories.filter((i) => where.productId.in.includes(i.productId)).map((i) => ({ ...i })),
      ),
      create: vi.fn(async ({ data }) => {
        const inv = { erpAvailable: 0, reservedQuantity: 0, lowStockThreshold: 5, updatedAt: new Date(), ...data };
        state.inventories.push(inv);
        return { ...inv };
      }),
      /** Reservation guard: only `reservedQuantity` may be written, never `erpAvailable`. */
      updateMany: vi.fn(async ({ where, data }) => {
        if ('erpAvailable' in data) throw new Error('Application code must never write erpAvailable');
        const inv = state.inventories.find(
          (i) => i.productId === where.productId && i.reservedQuantity === where.reservedQuantity,
        );
        if (!inv) return { count: 0 };
        inv.reservedQuantity = data.reservedQuantity;
        return { count: 1 };
      }),
    },
    productBranchStock: {
      findMany: vi.fn(async ({ where, distinct }) => {
        const rows = state.branchStocks.filter(
          (r) =>
            (where.productId === undefined ||
              (typeof where.productId === 'string' ? r.productId === where.productId : where.productId.in.includes(r.productId))) &&
            (where.branchId === undefined || r.branchId === where.branchId),
        );
        if (distinct) return [...new Set(rows.map((r) => r.productId))].map((productId) => ({ productId }));
        return rows.map((r) => ({
          ...r,
          branch: { name: (state.branches.find((b) => b.id === r.branchId) as Row | undefined)?.name ?? '' },
        }));
      }),
    },
    inventoryMovement: {
      create: vi.fn(async ({ data }) => {
        const movement = { createdAt: tick(), ...data };
        state.movements.push(movement);
        return { ...movement };
      }),
      findMany: vi.fn(async ({ where = {} }: { where?: Row } = {}) =>
        state.movements.filter((m) => (where.orderId === undefined || m.orderId === where.orderId)
          && (where.productId === undefined || m.productId === where.productId)).map((m) => ({ ...m }))),
      count: vi.fn(async ({ where = {} }: { where?: Row } = {}) =>
        state.movements.filter((m) => (where.orderId === undefined || m.orderId === where.orderId)
          && (where.productId === undefined || m.productId === where.productId)).length),
    },
    loyaltyAccount: {
      findUnique: vi.fn(async ({ where }) => {
        const account = state.loyaltyAccounts.find((a) => a.userId === where.userId);
        return account ? { balance: account.balance } : null;
      }),
      createMany: vi.fn(async ({ data }) => {
        let count = 0;
        for (const row of data as Row[]) {
          if (state.loyaltyAccounts.some((a) => a.userId === row.userId)) continue;
          state.loyaltyAccounts.push({ balance: 0, ...row });
          count++;
        }
        return { count };
      }),
      // Mirrors one conditional UPDATE: the check and the write happen without yielding.
      updateMany: vi.fn(async ({ where, data }) => {
        const account = state.loyaltyAccounts.find(
          (a) => a.userId === where.userId && (where.balance === undefined || a.balance >= where.balance.gte),
        );
        if (!account) return { count: 0 };
        const next =
          account.balance + (data.balance.increment ?? 0) - (data.balance.decrement ?? 0);
        if (next < 0) throw new Error('Check constraint chk_loyalty_accounts_balance_non_negative is violated');
        account.balance = next;
        return { count: 1 };
      }),
    },
    loyaltyTransaction: {
      findUnique: vi.fn(async ({ where }) => {
        const row = state.loyaltyTransactions.find((t) => t.idempotencyKey === where.idempotencyKey);
        return row ? { id: row.id } : null;
      }),
      findMany: vi.fn(async ({ where, orderBy, skip, take }) => {
        const ascending = Array.isArray(orderBy) && orderBy[0]?.createdAt === 'asc';
        const rows = filterLoyalty(where).sort((a, b) => {
          const byTime = a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
          return ascending ? byTime : -byTime;
        });
        const page = take === undefined ? rows : rows.slice(skip ?? 0, (skip ?? 0) + take);
        return page.map(toLoyaltyRow);
      }),
      count: vi.fn(async ({ where }) => filterLoyalty(where).length),
      create: vi.fn(async ({ data }) => {
        if (state.loyaltyTransactions.some((t) => t.idempotencyKey === data.idempotencyKey)) {
          throw uniqueViolation('uq_loyalty_tx_idempotency_key');
        }
        if (
          data.reversedTransactionId &&
          state.loyaltyTransactions.some((t) => t.reversedTransactionId === data.reversedTransactionId)
        ) {
          throw uniqueViolation('uq_loyalty_tx_reversed_transaction');
        }
        state.loyaltyTransactions.push({
          orderId: null,
          monetaryAmount: null,
          reversedTransactionId: null,
          createdBy: null,
          createdAt: tick(),
          ...data,
        });
        return { id: data.id };
      }),
      groupBy: vi.fn(async ({ where }) => {
        const sums = new Map<string, number>();
        for (const row of filterLoyalty(where)) sums.set(row.type, (sums.get(row.type) ?? 0) + row.pointsDelta);
        return [...sums].map(([type, sum]) => ({ type, _sum: { pointsDelta: sum } }));
      }),
    },
    coupon: {
      fields: { usageLimitTotal: fieldRef('usageLimitTotal') },
      findUnique: vi.fn(async ({ where }) => {
        const row = where.id ? byId(state.coupons, where.id) : state.coupons.find((c) => c.code === where.code);
        return row ? { ...row } : null;
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        state.coupons
          .filter((c) => matchesWhere(c, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(skip, skip + take)
          .map((c) => ({ ...c })),
      ),
      count: vi.fn(async ({ where }) => state.coupons.filter((c) => matchesWhere(c, where)).length),
      create: vi.fn(async ({ data }) => {
        if (state.coupons.some((c) => c.code === data.code)) throw uniqueViolation('uq_coupons_code');
        const now = tick();
        const row = {
          description: null,
          maxDiscountAmount: null,
          minOrderAmount: null,
          usageLimitTotal: null,
          usageLimitPerUser: null,
          timesUsed: 0,
          startsAt: null,
          endsAt: null,
          isActive: true,
          createdBy: null,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        state.coupons.push(row);
        return { ...row };
      }),
      update: vi.fn(async ({ where, data }) => {
        const row = byId(state.coupons, where.id) as Row;
        if (data.code !== undefined && state.coupons.some((c) => c.code === data.code && c.id !== row.id)) {
          throw uniqueViolation('uq_coupons_code');
        }
        applyUpdate(row, { ...data, updatedAt: tick() });
        return { ...row };
      }),
      // One conditional UPDATE: the check and the write happen without yielding.
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.coupons.filter((c) => matchesWhere(c, where));
        rows.forEach((c) => applyUpdate(c, { ...data, updatedAt: tick() }));
        return { count: rows.length };
      }),
    },
    returnRequest: {
      create: vi.fn(async ({ data }) => {
        if (state.returns.some((r) => r.orderId === data.orderId)) throw uniqueViolation('uq_return_requests_order_id');
        if (state.returns.some((r) => r.shipmentId === data.shipmentId)) throw uniqueViolation('uq_return_requests_shipment_id');
        const row = { reviewNote: null, reviewedBy: null, reviewedAt: null, operationStatus: 'PENDING', lastError: null, restockRequested: false,
          restockRecordedAt: null, returnedAt: null, createdAt: tick(), updatedAt: tick(), status: 'PENDING', ...data };
        state.returns.push(row);
        return { id: row.id };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const row = state.returns.find((r) => (where.id ? r.id === where.id : r.orderId === where.orderId));
        return row ? returnDetail(row) : null;
      }),
      findMany: vi.fn(async ({ where, skip = 0, take = 100 }) =>
        state.returns.filter((r) => matchesWhere(r, where)).sort((a, b) => b.createdAt - a.createdAt).slice(skip, skip + take).map(returnDetail)),
      count: vi.fn(async ({ where } = {}) => state.returns.filter((r) => matchesWhere(r, where)).length),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.returns.filter((r) => matchesWhere(r, where));
        rows.forEach((r) => { applyUpdate(r, data); r.updatedAt = tick(); });
        return { count: rows.length };
      }),
      update: vi.fn(async ({ where, data }) => {
        const row = state.returns.find((r) => r.id === where.id);
        if (!row) throw new Error('Not found');
        applyUpdate(row, data); return { id: row.id };
      }),
    },
    refundRequest: {
      create: vi.fn(async ({ data }) => {
        const row = { requestType: 'REFUND', policyVersion: null, policyEvaluation: null, reviewRequired: false, reviewReasons: null, returnReceivedAt: null,
          inspectedAt: null, inspectedBy: null, refundDueAt: null, priceDifferenceAmount: null, priceDifferenceStatus: null, overrideReason: null, overriddenBy: null,
          reasonCode: null, approvedAmount: null, reviewNote: null, reviewedBy: null, reviewedAt: null, payoutMethod: null, payoutDestination: null,
          payoutMask: null, payoutReference: null, attempts: 0, lastError: null, processedBy: null, processedAt: null, createdAt: tick(), updatedAt: tick(), status: 'REQUESTED', ...data };
        state.refundRequests.push(row);
        return { id: row.id };
      }),
      findUnique: vi.fn(async ({ where }) => { const row = state.refundRequests.find((r) => r.id === where.id); return row ? refundRequestDetail(row) : null; }),
      findMany: vi.fn(async ({ where, skip = 0, take = 100, orderBy }) =>
        state.refundRequests.filter((r) => matchesWhere(r, where)).sort((a, b) => (orderBy?.id === 'asc' ? a.id.localeCompare(b.id) : b.createdAt - a.createdAt)).slice(skip, skip + take).map(refundRequestDetail)),
      count: vi.fn(async ({ where } = {}) => state.refundRequests.filter((r) => matchesWhere(r, where)).length),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.refundRequests.filter((r) => matchesWhere(r, where));
        rows.forEach((r) => { applyUpdate(r, data); r.updatedAt = tick(); });
        return { count: rows.length };
      }),
    },
    refundRequestItem: {
      createMany: vi.fn(async ({ data }) => { state.refundRequestItems.push(...data.map((d: Row) => ({ receivedQuantity: null, inspectionOutcome: null,
        restockQuantity: null, replacementProductId: null, replacementProductName: null, replacementUnitPrice: null, ...d }))); return { count: data.length }; }),
      update: vi.fn(async ({ where, data }) => {
        const row = state.refundRequestItems.find((i) => i.id === where.id);
        if (!row) throw new Error('Not found'); applyUpdate(row, data); return { id: row.id };
      }),
    },
    refundRequestHistory: {
      create: vi.fn(async ({ data }) => { state.refundRequestHistory.push({ note: null, fromStatus: null, createdAt: tick(), ...data }); return { id: data.id }; }),
    },
    returnStatusHistory: {
      create: vi.fn(async ({ data }) => { state.returnHistory.push({ note: null, fromStatus: null, createdAt: tick(), ...data }); return { id: data.id }; }),
    },
    refund: {
      create: vi.fn(async ({ data }) => {
        if (state.refunds.some((r) => r.orderId === data.orderId)) throw uniqueViolation('uq_refunds_order_id');
        if (data.returnRequestId && state.refunds.some((r) => r.returnRequestId === data.returnRequestId)) throw uniqueViolation('uq_refunds_return_request_id');
        const row = { payoutMethod: null, payoutDestination: null, payoutMask: null, provider: null, providerReference: null, payoutReference: null,
          attempts: 0, lastError: null, processedBy: null, processedAt: null, createdAt: tick(), updatedAt: tick(), ...data };
        state.refunds.push(row);
        return { id: row.id };
      }),
      findUnique: vi.fn(async ({ where }) => {
        const row = state.refunds.find((r) => (where.id ? r.id === where.id : r.orderId === where.orderId));
        return row ? refundDetail(row) : null;
      }),
      findMany: vi.fn(async ({ where, skip = 0, take = 100, orderBy }) =>
        state.refunds.filter((r) => matchesWhere(r, where)).sort((a, b) => (orderBy?.id === 'asc' ? a.id.localeCompare(b.id) : b.createdAt - a.createdAt)).slice(skip, skip + take).map(refundDetail)),
      count: vi.fn(async ({ where } = {}) => state.refunds.filter((r) => matchesWhere(r, where)).length),
      updateMany: vi.fn(async ({ where, data }) => {
        const rows = state.refunds.filter((r) => matchesWhere(r, where));
        rows.forEach((r) => { applyUpdate(r, data); r.updatedAt = tick(); });
        return { count: rows.length };
      }),
    },
    /** Unique on (userId, scope, key), like `uq_idempotency_user_scope_key`. */
    idempotencyRecord: {
      findUnique: vi.fn(async ({ where }) => {
        const key = where.userId_scope_key;
        return state.idempotencyRecords.find((r) => r.userId === key.userId && r.scope === key.scope && r.key === key.key) ?? null;
      }),
      create: vi.fn(async ({ data }) => {
        if (state.idempotencyRecords.some((r) => r.userId === data.userId && r.scope === data.scope && r.key === data.key)) {
          throw uniqueViolation('uq_idempotency_user_scope_key');
        }
        const row = { createdAt: tick(), ...data };
        state.idempotencyRecords.push(row);
        return row;
      }),
    },
    couponRedemption: {
      findUnique: vi.fn(async ({ where }) => {
        const row = state.couponRedemptions.find((r) => r.orderId === where.orderId);
        return row ? { id: row.id, couponId: row.couponId } : null;
      }),
      count: vi.fn(async ({ where }) => redemptionsWhere(where).length),
      create: vi.fn(async ({ data }) => {
        if (state.couponRedemptions.some((r) => r.orderId === data.orderId)) {
          throw uniqueViolation('uq_coupon_redemptions_order_id');
        }
        state.couponRedemptions.push({ createdAt: tick(), ...data });
        return { id: data.id };
      }),
      findMany: vi.fn(async ({ where, skip, take }) =>
        redemptionsWhere(where)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(skip, skip + take)
          .map((r) => ({
            id: r.id,
            couponId: r.couponId,
            discountAmount: r.discountAmount,
            createdAt: r.createdAt,
            user: { id: r.user.id, fullName: r.user.fullName, phoneE164: r.user.phoneE164 },
            order: {
              id: r.order.id,
              orderNumber: r.order.orderNumber,
              status: r.order.status,
              totalAmount: r.order.totalAmount,
              couponCode: r.order.couponCode ?? null,
            },
            coupon: { code: (byId(state.coupons, r.couponId) as Row).code },
          })),
      ),
      groupBy: vi.fn(async ({ where }) =>
        [...new Set(redemptionsWhere(where).map((r) => r.userId))].map((userId) => ({ userId })),
      ),
      aggregate: vi.fn(async ({ where }) => ({
        _sum: { discountAmount: redemptionsWhere(where).reduce((sum, r) => sum + Number(r.discountAmount), 0) },
      })),
    },
    state,
  };

  function redemptionsWhere(where: Row): Row[] {
    return state.couponRedemptions
      .map((r) => ({ ...r, order: byId(state.orders, r.orderId) ?? {}, user: byId(state.users, r.userId) ?? {} }))
      .filter((r) => matchesWhere(r, where));
  }

  return mockPrisma;
}

export type MockPrisma = ReturnType<typeof createInMemoryOrdersPrisma>;

/** INBUCO's order.confirmed approval, as the webhook would have recorded it (needed before CONFIRMED -> PREPARING). */
export function approveInErp(db: MockPrisma, orderId: string, extra: Row = {}) {
  const fields = { erpConfirmedAt: new Date(), erpInvoice: null, erpApprovalBranchId: null, ...extra };
  const found = db.state.erpSubmissions.find((row) => row.orderId === orderId);
  if (found) Object.assign(found, fields);
  else db.state.erpSubmissions.push({ orderId, status: 'SUCCEEDED', attempts: 1, lastError: null, ...fields });
}

export function seedUser(db: MockPrisma, role: Role, fullName = `${role} User`) {
  const id = generateUuidV7();
  const phoneE164 = `+2010${Math.floor(10000000 + Math.random() * 89999999)}`;
  db.state.users.push({ id, fullName, phoneE164, email: null, role, status: 'ACTIVE', deletedAt: null });
  return { id, token: generateAccessToken({ userId: id, phoneE164, email: null, role }) };
}

export function seedProduct(
  db: MockPrisma,
  options: {
    price?: string;
    salePrice?: string | null;
    compareAtPrice?: string | null;
    /** ERP stock (`Inventory.erpAvailable`). */
    stock?: number;
    /** Local reservations (`Inventory.reservedQuantity`). */
    reserved?: number;
    name?: string;
    sku?: string | null;
    brandName?: string | null;
    productStatus?: string;
  } = {},
) {
  const {
    price = '250.50',
    salePrice = null,
    compareAtPrice = null,
    stock = 10,
    reserved = 0,
    name = 'Hydrating Serum',
    productStatus = 'ACTIVE',
    brandName = 'ORÈ Labs',
  } = options;
  const productId = generateUuidV7();
  const sku = options.sku === undefined ? `SKU-${productId.slice(-8)}` : options.sku;
  db.state.products.push({
    id: productId,
    erpExternalId: `erp-${productId}`,
    name,
    sku,
    status: productStatus,
    deletedAt: null,
    keyIngredient: 'Hyaluronic Acid',
    brandName,
    imageUrl: `https://cdn.example.com/${productId}.jpg`,
    sizeValue: 30,
    sizeUnit: 'ML',
    regularPrice: price,
    salePrice,
    compareAtPrice,
    currency: 'SAR',
  });
  db.state.inventories.push({
    productId,
    erpAvailable: stock,
    reservedQuantity: reserved,
    lowStockThreshold: 5,
  });
  return productId;
}

export function seedBranchStock(db: MockPrisma, productId: string, branchId: string, erpAvailable: number) {
  db.state.branchStocks.push({ productId, branchId, erpAvailable });
}

export function addToCart(db: MockPrisma, userId: string, productId: string, quantity: number) {
  let cart = db.state.carts.find((c) => c.userId === userId);
  if (!cart) {
    cart = { id: generateUuidV7(), userId, couponId: null };
    db.state.carts.push(cart);
  }
  db.state.cartItems.push({
    id: generateUuidV7(),
    cartId: cart.id,
    productId,
    quantity,
    createdAt: new Date(Date.now() + db.state.cartItems.length),
  });
}

export function seedCoupon(db: MockPrisma, overrides: Row = {}) {
  const id = generateUuidV7();
  const createdAt = new Date(Date.UTC(2026, 0, 1) + db.state.coupons.length * 1000);
  const row = {
    id,
    code: `SAVE${db.state.coupons.length + 10}`,
    description: null,
    discountType: 'PERCENTAGE',
    discountValue: '10.00',
    maxDiscountAmount: null,
    minOrderAmount: null,
    usageLimitTotal: null,
    usageLimitPerUser: null,
    timesUsed: 0,
    startsAt: null,
    endsAt: null,
    isActive: true,
    createdBy: null,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    ...overrides,
  };
  db.state.coupons.push(row);
  return row;
}

export function seedAddress(db: MockPrisma, userId: string, areaOptions: { isDeliverable?: boolean } = {}) {
  const cityId = generateUuidV7();
  const areaId = generateUuidV7();
  const id = generateUuidV7();
  db.state.cities.push({ id: cityId, name: 'Cairo', isActive: true });
  db.state.areas.push({
    id: areaId,
    cityId,
    name: 'New Cairo',
    isActive: true,
    isDeliverable: areaOptions.isDeliverable ?? true,
  });
  db.state.addresses.push({
    id,
    userId,
    areaId,
    recipientName: 'Sarah Nour',
    recipientPhone: '01011112222',
    street: '90th Street',
    building: '12',
    floor: '3',
    apartment: '302',
    landmark: 'Near the mall',
    shortAddress: 'ABCD1234',
    latitude: null,
    longitude: null,
  });
  return id;
}

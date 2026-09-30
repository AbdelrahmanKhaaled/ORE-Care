import express, { type Express } from 'express';
import { vi, type Mock } from 'vitest';

import { createApp } from '@/app.js';
import { createErrorHandler } from '@/common/errors/errorHandler.js';
import { generateAccessToken } from '@/common/utils/jwt.js';
import { generateUuidV7 } from '@/common/utils/uuid.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';
import { createAdminModule } from '@/modules/admin/admin.module.js';
import type { InventoryService } from '@/modules/inventory/inventory.service.js';
import type { OrdersService } from '@/modules/orders/orders.service.js';
import type { ReviewsService } from '@/modules/reviews/reviews.service.js';

export type ModelStub = Record<string, Mock>;
export type PrismaStub = Record<string, ModelStub> & { $transaction: Mock; $queryRaw: Mock };

/**
 * Prisma stand-in where every `model.method` is a lazily created `vi.fn()`.
 * `$transaction(cb)` runs the callback with the stub itself.
 */
export function createPrismaStub(): PrismaStub {
  const models = new Map<string, ModelStub>();

  const createModel = (): ModelStub => {
    const fns = new Map<string, Mock>();
    return new Proxy({} as ModelStub, {
      get(_target, key) {
        if (typeof key !== 'string' || key === 'then') return undefined;
        let fn = fns.get(key);
        if (!fn) {
          fn = vi.fn();
          fns.set(key, fn);
        }
        return fn;
      },
    });
  };

  const $queryRaw = vi.fn().mockResolvedValue([{ 1: 1 }]);
  const $transaction = vi.fn(async (callback: (tx: PrismaStub) => Promise<unknown>) => callback(stub));

  const stub: PrismaStub = new Proxy({} as PrismaStub, {
    get(_target, key) {
      if (typeof key !== 'string' || key === 'then') return undefined;
      if (key === '$transaction') return $transaction;
      if (key === '$queryRaw') return $queryRaw;
      let model = models.get(key);
      if (!model) {
        model = createModel();
        models.set(key, model);
      }
      return model;
    },
  });

  return stub;
}

// -----------------------------------------------------------------------------
// Users & tokens
// -----------------------------------------------------------------------------

export interface UserFixture {
  id: string;
  fullName: string;
  phoneE164: string;
  email: string | null;
  role: 'CUSTOMER' | 'ADMIN' | 'SUPER_ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  passwordHash: string;
  phoneVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  deletedAt: Date | null;
  profile: { avatarUrl: string | null; gender: string | null; dateOfBirth: Date | null } | null;
  skinProfile: { id: string } | null;
  _count: { orders: number; addresses: number };
}

let phoneCounter = 10_000_000;

export function makeUser(
  role: UserFixture['role'],
  overrides: Partial<UserFixture> = {},
): { user: UserFixture; token: string } {
  const user: UserFixture = {
    id: generateUuidV7(),
    fullName: `${role} User`,
    phoneE164: `+2010${phoneCounter++}`,
    email: `${role.toLowerCase()}-${phoneCounter}@example.com`,
    role,
    status: 'ACTIVE',
    passwordHash: '$argon2id$secret-hash',
    phoneVerifiedAt: new Date('2026-01-01T00:00:00Z'),
    lastLoginAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    deletedAt: null,
    profile: null,
    skinProfile: null,
    _count: { orders: 0, addresses: 0 },
    ...overrides,
  };
  const token = generateAccessToken({ userId: user.id, phoneE164: user.phoneE164, email: user.email, role });
  return { user, token };
}

/** Serves `user.findUnique` (used by auth middleware and the users sub-module) from fixtures. */
export function registerUsers(db: PrismaStub, users: UserFixture[]): void {
  db.user!.findUnique!.mockImplementation(async ({ where }: { where: { id: string } }) => {
    const user = users.find((u) => u.id === where.id);
    return user ? structuredClone(user) : null;
  });
}

/** Lets an ADMIN pass every `requirePermission` check. SUPER_ADMIN never consults this. */
export function grantAllAdminPermissions(db: PrismaStub): void {
  db.adminPermission!.findFirst!.mockResolvedValue({ id: 'permission-granted' });
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

// -----------------------------------------------------------------------------
// Apps
// -----------------------------------------------------------------------------

/** The real application (all modules) backed by the Prisma stub. */
export function buildFullApp(db: PrismaStub): Express {
  return createApp({ config: env, appInfo, prisma: db as unknown as PrismaClient });
}

export interface ServiceMocks {
  ordersService: {
    getAllOrders: Mock;
    getOrderDetails: Mock;
    confirmOrder: Mock;
    updateOrderStatus: Mock;
    cancelOrderAsAdmin: Mock;
  };
  inventoryService: { adjustStock: Mock; getVariantMovements: Mock };
  reviewsService: { moderateReview: Mock };
}

export function createServiceMocks(): ServiceMocks {
  return {
    ordersService: {
      getAllOrders: vi.fn(),
      getOrderDetails: vi.fn(),
      confirmOrder: vi.fn(),
      updateOrderStatus: vi.fn(),
      cancelOrderAsAdmin: vi.fn(),
    },
    inventoryService: { adjustStock: vi.fn(), getVariantMovements: vi.fn() },
    reviewsService: { moderateReview: vi.fn() },
  };
}

/** Only the admin router, with the reused feature services replaced by mocks. */
export function buildAdminApp(db: PrismaStub, services: ServiceMocks): Express {
  const adminModule = createAdminModule({
    database: db as unknown as PrismaClient,
    ordersService: services.ordersService as unknown as OrdersService,
    inventoryService: services.inventoryService as unknown as InventoryService,
    reviewsService: services.reviewsService as unknown as ReviewsService,
  });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminModule.router);
  app.use(createErrorHandler());
  return app;
}

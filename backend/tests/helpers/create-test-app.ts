import { vi } from 'vitest';

import { createApp } from '@/app.js';
import { appInfo } from '@/config/app-info.js';
import { env } from '@/config/env.js';
import type { PrismaClient } from '@/database/prisma.js';

/** Builds the real Express app with a stubbed Prisma client (no database connection). */
export function createTestApp(options: { databaseUp?: boolean } = {}) {
  const { databaseUp = true } = options;

  const $queryRaw = vi.fn(() =>
    databaseUp ? Promise.resolve([{ 1: 1 }]) : Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:3306')),
  );
  const prisma = { $queryRaw } as unknown as PrismaClient;

  return { app: createApp({ config: env, appInfo, prisma }), $queryRaw };
}

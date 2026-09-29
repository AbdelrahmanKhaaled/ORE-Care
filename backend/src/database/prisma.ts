import { PrismaMariaDb } from '@prisma/adapter-mariadb';

import { env } from '@/config/env.js';
import { PrismaClient } from '@/generated/prisma/client.js';

export type { PrismaClient };

/** Fail fast when MySQL is unreachable instead of waiting on the driver's long defaults. */
const DEFAULT_POOL_OPTIONS: Record<string, string> = {
  connectTimeout: '5000',
  acquireTimeout: '5000',
  connectionLimit: '10',
};

function withDefaultPoolOptions(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  for (const [key, value] of Object.entries(DEFAULT_POOL_OPTIONS)) {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.toString();
}

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaMariaDb(withDefaultPoolOptions(env.DATABASE_URL));

  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/** Single shared Prisma Client for the whole process (reused across `tsx watch` reloads). */
export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}

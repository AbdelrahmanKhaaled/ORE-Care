/**
 * Test-data helper for e2e/notifications.spec.ts. The API can mark notifications read but never unread,
 * so the spec uses this to put a customer's notifications back exactly as it found them.
 * Runs with the backend's tsx, tsconfig and .env from backend/: `npx tsx <this file>`, input JSON in
 * NOTIFICATION_READ_STATE (or the first argument).
 * Input: { userPhone: string; entries: { id: string; readAt: string | null }[] }
 */

interface Input {
  userPhone: string;
  entries: { id: string; readAt: string | null }[];
}

/** The slice of the backend's Prisma client used here. */
interface BackendPrisma {
  prisma: {
    user: { findUnique(args: { where: { phoneE164: string }; select: { id: true } }): Promise<{ id: string } | null> };
    notification: { updateMany(args: { where: { id: string; userId: string }; data: { readAt: Date | null } }): Promise<unknown> };
  };
  disconnectPrisma(): Promise<void>;
}

// Loaded at run time so the customer app's typecheck never compiles backend code.
const backendPrisma = new URL("../../../backend/src/database/prisma.ts", import.meta.url).href;
const { prisma, disconnectPrisma } = (await import(backendPrisma)) as BackendPrisma;

const input = JSON.parse(process.env.NOTIFICATION_READ_STATE ?? process.argv[2] ?? "{}") as Input;
try {
  const user = await prisma.user.findUnique({ where: { phoneE164: input.userPhone }, select: { id: true } });
  if (!user) throw new Error(`No user ${input.userPhone}`);
  for (const { id, readAt } of input.entries) {
    await prisma.notification.updateMany({ where: { id, userId: user.id }, data: { readAt: readAt === null ? null : new Date(readAt) } });
  }
} finally {
  await disconnectPrisma();
}

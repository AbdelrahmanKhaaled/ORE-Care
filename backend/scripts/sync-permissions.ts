/** Upserts ONLY the permission catalog (modules + permissions; assigns nothing to anyone). Safe to run repeatedly. */
import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { seedPermissions } from '../prisma/seeds/permissions.seed.js';

try {
  console.info(JSON.stringify(await seedPermissions(prisma)));
} finally {
  await disconnectPrisma();
}

/**
 * Removes ONLY the dummy mobile catalog (MOBILE-TEST- products/orders, mobile-test- categories/brands/tags, seed user).
 *   npm run clear:mobile-catalog              # refuses if a real order references a seed product
 *   npm run clear:mobile-catalog -- --force   # detaches such order items (product link set to null) and continues
 */
import { config } from 'dotenv';

import { disconnectPrisma, prisma } from '../src/database/prisma.js';

import { clearMobileCatalog } from './mobile-catalog.lib.js';

config({ quiet: true });

clearMobileCatalog(prisma, { force: process.argv.includes('--force') })
  .then((r) => console.log('Removed:', r))
  .catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => disconnectPrisma());

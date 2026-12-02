/**
 * Manual INBUCO synchronisation from the command line (the same service the admin dashboard calls).
 *
 *   npm run erp:sync -w @ore-care/backend -- full          # initial import (store, branches, categories, products, stock)
 *   npm run erp:sync -w @ore-care/backend -- incremental   # changed products since the stored checkpoint (+ stock)
 *   npm run erp:sync -w @ore-care/backend -- stock         # stock and price refresh only
 *
 * No scheduler: the polling interval is intentionally not decided yet.
 */
import { config as loadEnv } from 'dotenv';

import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { InbucoCatalogClient } from '../src/modules/erp/inbuco.client.js';
import { ErpSyncService } from '../src/modules/erp/inbuco.sync.js';

loadEnv({ quiet: true });

async function main(): Promise<void> {
  const mode = process.argv[2];
  const service = new ErpSyncService({ prisma, source: InbucoCatalogClient.fromEnvironment() });
  const run = { full: () => service.runFull(), incremental: () => service.runIncremental(), stock: () => service.runStock() }[mode ?? ''];
  if (!run) throw new Error('Usage: erp-sync <full|incremental|stock>');
  const result = await run();
  console.log(`Synchronisation ${result.runId} (${result.type}) ${result.status}`);
  console.dir(result.summary, { depth: 4 });
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());

/**
 * Controlled cleanup of the pre-INBUCO dummy catalog and test transactions.
 *
 *   npm run cleanup:dummy-catalog -w @ore-care/backend                       # DRY RUN (default): only prints what would go
 *   npm run cleanup:dummy-catalog -w @ore-care/backend -- --orders=all       # dry run, also counting every order
 *   npm run cleanup:dummy-catalog -w @ore-care/backend -- --execute --confirm-database=<name>
 *   ... add --allow-production ONLY with explicit approval when NODE_ENV=production
 *
 * Never deletes ERP records, admin accounts, permissions, settings or integration configuration.
 * See docs/integrations/inbuco-phase1.md.
 */
import { config as loadEnv } from 'dotenv';

import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import {
  assertExecutionAllowed,
  databaseNameOf,
  executeCleanup,
  parseCleanupArgs,
  planCleanup,
} from '../src/modules/erp/catalog-cleanup.js';

loadEnv({ quiet: true });

async function main(): Promise<void> {
  const args = parseCleanupArgs(process.argv.slice(2));
  const database = databaseNameOf(process.env.DATABASE_URL);
  console.log(`Target database: ${database ?? '(unknown)'}  |  NODE_ENV=${process.env.NODE_ENV ?? '(unset)'}  |  orders scope: ${args.orders}`);

  if (!args.execute) {
    const plan = await planCleanup(prisma, { orders: args.orders });
    console.log('\nDRY RUN - nothing was changed. Would remove:');
    console.table({ ...plan, carts: plan.carts.itemsRemoved, blockers: plan.blockers.length });
    for (const blocker of plan.blockers) console.log(`  BLOCKER: ${blocker}`);
    console.log(`\nTo execute: --execute --confirm-database=${database ?? '<name>'}`);
    return;
  }

  assertExecutionAllowed(args, process.env);
  const plan = await executeCleanup(prisma, { orders: args.orders });
  console.log('\nCleanup executed in one transaction. Removed:');
  console.table({ ...plan, carts: plan.carts.itemsRemoved, blockers: plan.blockers.length });
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());

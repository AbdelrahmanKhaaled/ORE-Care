/**
 * Legacy INBUCO approval audit / backfill (see src/modules/integrations/erp-approval-audit.ts).
 *   npx tsx scripts/erp-approval-backfill.ts                 # DRY RUN (default): reports only, writes nothing
 *   npx tsx scripts/erp-approval-backfill.ts --notes         # + legacy status-note review
 *   npx tsx scripts/erp-approval-backfill.ts --apply         # records approvals ONLY where a stored authenticated webhook proves them
 * Never changes an order status, never approves without stored evidence, idempotent. Back up the database first.
 */
import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { InventoryRepository } from '../src/modules/inventory/inventory.repository.js';
import { InventoryService } from '../src/modules/inventory/inventory.service.js';
import { auditLegacyErpApprovals } from '../src/modules/integrations/erp-approval-audit.js';

try {
  const report = await auditLegacyErpApprovals(prisma, new InventoryService(new InventoryRepository(prisma)), {
    apply: process.argv.includes('--apply'), includeNotes: process.argv.includes('--notes'),
  });
  console.info(JSON.stringify(report, null, 2));
} finally {
  await disconnectPrisma();
}

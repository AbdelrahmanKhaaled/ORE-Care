/**
 * Encrypts legacy plaintext payout destinations (refund_requests + refunds) with PAYOUT_ENCRYPTION_KEYS.
 *   npx tsx scripts/encrypt-payout-destinations.ts            # DRY RUN: counters only
 *   npx tsx scripts/encrypt-payout-destinations.ts --apply    # encrypt legacy plaintext
 *   npx tsx scripts/encrypt-payout-destinations.ts --apply --rotate   # also re-encrypt values of non-active keys
 * Never prints a destination. Idempotent. Back up the database first.
 */
import { payoutCipherFromEnv } from '../src/common/utils/payout-crypto.js';
import { disconnectPrisma, prisma } from '../src/database/prisma.js';
import { migratePayoutDestinations } from '../src/modules/refund-requests/payout-encryption-migration.js';

const apply = process.argv.includes('--apply');
const rotate = process.argv.includes('--rotate');
const cipher = payoutCipherFromEnv();
if (!cipher) {
  console.error('PAYOUT_ENCRYPTION_KEYS is not configured; refusing to run.');
  process.exit(2);
}
try {
  const reports = await migratePayoutDestinations(prisma, cipher, { apply, rotate });
  console.info(JSON.stringify({ mode: apply ? 'APPLY' : 'DRY_RUN', rotate, activeKeyId: cipher.activeKeyId, reports }, null, 2));
  if (reports.some((r) => r.failed > 0)) process.exitCode = 1;
} finally {
  await disconnectPrisma();
}

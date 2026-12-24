import { PayoutCipher, payoutAad } from '../../common/utils/payout-crypto.js';
import type { PrismaClient } from '../../database/prisma.js';

export interface PayoutEncryptionReport {
  table: 'refund_requests' | 'refunds';
  withDestination: number;
  alreadyEncrypted: number;
  legacyPlaintext: number;
  /** Encrypted with a key other than the active one (only counted; `rotate` re-encrypts them). */
  otherKey: number;
  encrypted: number;
  rotated: number;
  failed: number;
}

type Row = { id: string; payoutDestination: string | null };

/**
 * Encrypts legacy plaintext payout destinations in place (and, with `rotate`, re-encrypts values of an older key with the
 * active one). Dry run by default: nothing is written and no value is ever printed or returned, only counters.
 * Idempotent: an already-encrypted value of the active key is left untouched; each row is updated conditionally on the exact
 * value that was read, so a concurrent change is never overwritten.
 */
export async function migratePayoutDestinations(
  prisma: PrismaClient,
  cipher: PayoutCipher,
  options: { apply: boolean; rotate?: boolean; batchSize?: number },
): Promise<PayoutEncryptionReport[]> {
  const reports: PayoutEncryptionReport[] = [];
  for (const table of ['refund_requests', 'refunds'] as const) {
    const report: PayoutEncryptionReport = { table, withDestination: 0, alreadyEncrypted: 0, legacyPlaintext: 0, otherKey: 0, encrypted: 0, rotated: 0, failed: 0 };
    let cursor: string | undefined;
    for (;;) {
      const batch: Row[] = table === 'refund_requests'
        ? await prisma.refundRequest.findMany({ where: { payoutDestination: { not: null }, ...(cursor && { id: { gt: cursor } }) }, select: { id: true, payoutDestination: true }, orderBy: { id: 'asc' }, take: options.batchSize ?? 200 })
        : await prisma.refund.findMany({ where: { payoutDestination: { not: null }, ...(cursor && { id: { gt: cursor } }) }, select: { id: true, payoutDestination: true }, orderBy: { id: 'asc' }, take: options.batchSize ?? 200 });
      if (batch.length === 0) break;
      cursor = batch[batch.length - 1]!.id;
      for (const row of batch) {
        const stored = row.payoutDestination!;
        report.withDestination += 1;
        const keyId = PayoutCipher.keyIdOf(stored);
        let next: string | null = null;
        if (keyId === null) { report.legacyPlaintext += 1; next = cipher.encrypt(stored, payoutAad(table, row.id)); }
        else if (keyId === cipher.activeKeyId) report.alreadyEncrypted += 1;
        else {
          report.otherKey += 1;
          if (options.rotate) {
            try { next = cipher.encrypt(cipher.decrypt(stored, payoutAad(table, row.id)), payoutAad(table, row.id)); } catch { report.failed += 1; }
          }
        }
        if (next === null || !options.apply) continue;
        const where = { id: row.id, payoutDestination: stored };
        const result = table === 'refund_requests'
          ? await prisma.refundRequest.updateMany({ where, data: { payoutDestination: next } })
          : await prisma.refund.updateMany({ where, data: { payoutDestination: next } });
        if (result.count === 1) { if (keyId === null) report.encrypted += 1; else report.rotated += 1; } else report.failed += 1;
      }
    }
    reports.push(report);
  }
  return reports;
}

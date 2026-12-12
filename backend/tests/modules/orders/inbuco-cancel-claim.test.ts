import { describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '@/database/prisma.js';
import { OrderIntegrationService } from '@/modules/integrations/order-integration.service.js';

/**
 * The in-memory Prisma fake runs transactions one after another, so it cannot reproduce two callers that both read
 * `cancelStatus = null` before either writes (found on real MySQL: five concurrent cancellations sent five
 * order.cancelled). This pins the contract that closes it: the claim is a compare-and-swap on the state that was read.
 */
function service(claimCount: number, cancelStatus: 'FAILED' | 'UNKNOWN' | null = null) {
  const updateMany = vi.fn(async () => ({ count: claimCount }));
  const tx = {
    erpOrderSubmission: {
      findUnique: vi.fn(async () => ({ status: 'SUCCEEDED', cancelStatus })),
      updateMany,
    },
  };
  const db = { $transaction: vi.fn(async (callback: (t: unknown) => Promise<unknown>) => callback(tx)), erpOrderSubmission: { update: vi.fn() } };
  const erp = { submitOrder: vi.fn(), submitCancellation: vi.fn(async () => ({ providerStatus: 'PROCESSED' })) };
  return { integration: new OrderIntegrationService(db as unknown as PrismaClient, erp), erp, updateMany, db };
}

describe('INBUCO cancellation claim', () => {
  it.each([[null], ['FAILED'], ['UNKNOWN']] as const)('claims conditionally on the observed cancelStatus (%s) and sends once', async (observed) => {
    const { integration, erp, updateMany, db } = service(1, observed);
    await integration.cancel('order-1');
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { orderId: 'order-1', cancelStatus: observed } }));
    expect(erp.submitCancellation).toHaveBeenCalledTimes(1);
    expect(db.erpOrderSubmission.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cancelStatus: 'SUCCEEDED' }) }));
  });

  it('a caller that lost the claim (another caller changed the row first) is a 409 and never contacts INBUCO', async () => {
    const { integration, erp, db } = service(0);
    await expect(integration.cancel('order-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(erp.submitCancellation).not.toHaveBeenCalled();
    expect(db.erpOrderSubmission.update).not.toHaveBeenCalled();
  });
});

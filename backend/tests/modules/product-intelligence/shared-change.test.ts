import { describe, expect, it, vi } from 'vitest';
import { ProductIntelligenceRepository } from '../../../src/modules/product-intelligence/product-intelligence.repository.js';

type Call = { where: { productId: { in: string[] } }; data?: Record<string, unknown> };

describe('a shared change that concerns many products', () => {
  it('reaches every product once, locks all of them before reading approvals, and never sends a very long list', async () => {
    const ids = Array.from({ length: 1201 }, (_, n) => `p${String(1200 - n).padStart(4, '0')}`);
    const isApproved = (id: string) => Number(id.slice(1)) % 2 === 0;
    const steps: string[] = [];
    const raised: string[] = [];
    const withdrawn: string[] = [];
    const sizes: number[] = [];
    const db = {
      productIntelligence: {
        updateMany: vi.fn(async ({ where, data }: Call) => {
          sizes.push(where.productId.in.length);
          steps.push(data!.version ? 'raise' : 'withdraw');
          (data!.version ? raised : withdrawn).push(...where.productId.in);
        }),
        findMany: vi.fn(async ({ where }: Call) => {
          sizes.push(where.productId.in.length);
          steps.push('read');
          return where.productId.in.filter(isApproved).map((productId) => ({ productId, version: 2 }));
        }),
      },
      productIntelligenceEvent: { createMany: vi.fn(async (_: { data: Array<{ productId: string }> }) => undefined) },
    };
    const repository = new ProductIntelligenceRepository(db as never);
    const result = await repository.invalidateProductIds(ids, { reason: 'Rule approved', actorId: null }, db as never);

    const all = [...ids].sort();
    expect(result).toEqual({ affected: 1201, approvalsWithdrawn: 601 });
    expect(raised).toEqual(all);
    expect(withdrawn).toEqual(all.filter(isApproved));
    expect(db.productIntelligenceEvent.createMany.mock.calls[0]![0].data.map((event) => event.productId)).toEqual(all.filter(isApproved));
    expect(steps).toEqual(['raise', 'raise', 'raise', 'read', 'read', 'read', 'withdraw', 'withdraw']);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(500);
  });
});

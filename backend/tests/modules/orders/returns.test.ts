import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/common/errors/AppError.js';
import type { ReturnDetail, ReturnsRepository } from '@/modules/returns/returns.repository.js';
import { ReturnsService } from '@/modules/returns/returns.service.js';

describe('Return request lifecycle', () => {
  const shipment = { id: 'shipment', externalId: 'original-package', barcode: 'original-barcode', invoice: null, operationStatus: 'SUCCEEDED' };
  let order: Record<string, unknown>;
  let current: ReturnDetail | null;
  const gateway = { validateContract: vi.fn(), initiate: vi.fn(async (_identifier: unknown) => {}) };
  let service: ReturnsService;
  beforeEach(() => {
    current = null;
    order = { id: 'order', userId: 'owner', status: 'DELIVERED', shipment, returnRequest: null };
    gateway.validateContract.mockReset(); gateway.initiate.mockReset(); gateway.initiate.mockResolvedValue();
    const repository = {
      getOrder: vi.fn(async () => order),
      create: vi.fn(async (data) => {
        if (current) throw Object.assign(new Error('duplicate'), { code: 'P2002' });
        current = { ...data, shipment, status: 'PENDING', operationStatus: 'PENDING', order } as unknown as ReturnDetail;
        order.returnRequest = current; return current;
      }),
      get: vi.fn(async () => current),
      review: vi.fn(async (_id, status, actorId, note) => {
        if (!current || current.status !== 'PENDING') return { count: 0 };
        Object.assign(current, { status, reviewedBy: actorId, reviewNote: note }); return { count: 1 };
      }),
      claim: vi.fn(async () => {
        if (!current || current.status !== 'APPROVED' || current.operationStatus !== 'PENDING') return { count: 0 };
        current.operationStatus = 'PROCESSING'; return { count: 1 };
      }),
      update: vi.fn(async (_id, data) => { Object.assign(current!, data); return current; }),
      advance: vi.fn(async (_id, from, to) => {
        if (!current || current.status !== from) return { count: 0 };
        Object.assign(current, { status: to }); return { count: 1 };
      }),
    } as unknown as ReturnsRepository;
    service = new ReturnsService(repository, gateway);
  });

  it('creates a pending return against the original persisted shipment', async () => {
    expect(await service.request('owner', 'order', 'Damaged item')).toMatchObject({ status: 'PENDING', shipmentId: 'shipment' });
  });
  it('rejects duplicate requests and foreign orders', async () => {
    await expect(service.request('other', 'order', 'Reason')).rejects.toMatchObject({ statusCode: 404 });
    await service.request('owner', 'order', 'Reason');
    await expect(service.request('owner', 'order', 'Reason')).rejects.toMatchObject({ statusCode: 409 });
  });
  it('requires delivered status and a persistent original shipment identifier', async () => {
    order.status = 'OUT_FOR_DELIVERY';
    await expect(service.request('owner', 'order', 'Reason')).rejects.toThrow('delivered');
    order.status = 'DELIVERED'; order.shipment = null;
    await expect(service.request('owner', 'order', 'Reason')).rejects.toThrow('persistent');
  });
  it('approves independently and initiates exactly one return shipment', async () => {
    const result = await service.request('owner', 'order', 'Reason');
    await service.review('admin', result.id, 'APPROVED', 'Accepted');
    expect(current?.status).toBe('APPROVED'); expect(gateway.initiate).not.toHaveBeenCalled();
    await service.initiate(result.id); await service.initiate(result.id);
    expect(current?.status).toBe('RETURN_IN_PROGRESS');
    expect(gateway.initiate).toHaveBeenCalledExactlyOnceWith({ id: 'original-package' });
  });
  it('rejects a pending return without contacting shipping and prevents later approval', async () => {
    const result = await service.request('owner', 'order', 'Reason');
    await service.review('admin', result.id, 'REJECTED', 'Not eligible');
    await expect(service.review('admin', result.id, 'APPROVED')).rejects.toMatchObject({ statusCode: 409 });
    await expect(service.initiate(result.id)).rejects.toThrow('Approve'); expect(gateway.initiate).not.toHaveBeenCalled();
  });
  it('blocks ambiguous shipment retries until reconciliation', async () => {
    const result = await service.request('owner', 'order', 'Reason'); await service.review('admin', result.id, 'APPROVED');
    gateway.initiate.mockRejectedValueOnce(AppError.serviceUnavailable('Timeout', { outcome: 'UNKNOWN' }));
    await expect(service.initiate(result.id)).rejects.toThrow('Timeout'); expect(current?.operationStatus).toBe('UNKNOWN');
    await expect(service.initiate(result.id)).rejects.toThrow('reconciliation'); expect(gateway.initiate).toHaveBeenCalledTimes(1);
  });
  it('leaves approval intact when the provider contract is unavailable', async () => {
    const result = await service.request('owner', 'order', 'Reason'); await service.review('admin', result.id, 'APPROVED');
    gateway.validateContract.mockImplementationOnce(() => { throw AppError.serviceUnavailable('Missing contract'); });
    await expect(service.initiate(result.id)).rejects.toThrow('Missing contract');
    expect(current?.status).toBe('APPROVED'); expect(current?.operationStatus).toBe('PENDING');
    expect(gateway.initiate).not.toHaveBeenCalled();
  });
  it('guards the database uniqueness race when two requests pass the initial check', async () => {
    await service.request('owner', 'order', 'Reason'); order.returnRequest = null;
    await expect(service.request('owner', 'order', 'Second request')).rejects.toMatchObject({ statusCode: 409 });
  });
  it('advances receipt and completion without changing the original order or payment', async () => {
    const result = await service.request('owner', 'order', 'Reason'); await service.review('admin', result.id, 'APPROVED');
    await expect(service.advance(result.id, 'COMPLETED')).rejects.toMatchObject({ statusCode: 409 });
    await service.initiate(result.id); await service.advance(result.id, 'RETURNED'); await service.advance(result.id, 'COMPLETED');
    expect(current?.status).toBe('COMPLETED'); expect(order.status).toBe('DELIVERED');
  });
});

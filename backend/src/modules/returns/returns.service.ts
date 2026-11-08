import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PackageIdentifier } from '../integrations/logestechs.client.js';
import type { ReturnDetail, ReturnsRepository } from './returns.repository.js';

export interface ReturnShipmentGateway {
  /** Verify delivered-package eligibility and response semantics before making a mutation. */
  validateContract(): void;
  initiate(identifier: PackageIdentifier): Promise<void>;
}

export class ReturnsService {
  constructor(private readonly repository: ReturnsRepository, private readonly provider: ReturnShipmentGateway) {}

  async request(userId: string, orderId: string, reason: string) {
    const order = await this.repository.getOrder(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    if (order.returnRequest) throw AppError.conflict('A return request already exists for this order');
    if (order.status !== 'DELIVERED') throw AppError.conflict('Only delivered orders can be returned');
    const shipment = order.shipment;
    if (!shipment || shipment.operationStatus !== 'SUCCEEDED' || !(shipment.externalId || shipment.barcode || shipment.invoice)) {
      throw AppError.conflict('The original shipment must have a persistent Logestechs package identifier before requesting a return');
    }
    try {
      return await this.repository.create({ id: generateUuidV7(), orderId, shipmentId: shipment.id, reason });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2002') {
        throw AppError.conflict('A return request already exists for this order');
      }
      throw error;
    }
  }

  list(page: number, limit: number) { return this.repository.list(page, limit); }

  async review(actorId: string, id: string, status: 'APPROVED' | 'REJECTED', note?: string) {
    const current = await this.get(id);
    if (current.status === status) return current;
    const changed = await this.repository.review(id, status, actorId, note);
    if (!changed.count) throw AppError.conflict('Only pending return requests can be approved or rejected');
    return this.get(id);
  }

  async initiate(id: string) {
    const current = await this.get(id);
    if (current.operationStatus === 'SUCCEEDED') return current;
    if (current.status !== 'APPROVED') throw AppError.conflict('Approve the return request before initiating a shipment');
    this.provider.validateContract();
    const identifier = packageIdentifier(current);
    const claim = await this.repository.claim(id);
    if (!claim.count) throw AppError.conflict('Return shipment is in progress or requires reconciliation; it cannot be sent twice');
    try {
      await this.provider.initiate(identifier);
    } catch (error) {
      // No provider idempotency guarantee is documented: an ambiguous outcome must not auto-retry.
      const details = error instanceof AppError ? error.details as { outcome?: string } | undefined : undefined;
      await this.repository.update(id, { operationStatus: details?.outcome === 'FAILED' ? 'PENDING' : 'UNKNOWN',
        lastError: error instanceof AppError ? error.message.slice(0, 500) : 'Return shipment requires reconciliation' });
      throw error;
    }
    return this.repository.update(id, { status: 'RETURN_IN_PROGRESS', operationStatus: 'SUCCEEDED' });
  }

  async advance(id: string, status: 'RETURNED' | 'COMPLETED') {
    const current = await this.get(id);
    const expected = status === 'RETURNED' ? 'RETURN_IN_PROGRESS' : 'RETURNED';
    const result = await this.repository.advance(id, expected, status);
    if (!result.count) throw AppError.conflict(`Only ${expected} return requests can become ${status}`);
    // Refund and ERP restock contracts are not provided; no financial/inventory mutations here.
    return this.get(current.id);
  }

  private async get(id: string) {
    const request = await this.repository.get(id);
    if (!request) throw AppError.notFound('Return request not found');
    return request;
  }
}

function packageIdentifier(request: ReturnDetail): PackageIdentifier {
  if (request.shipment.externalId) return { id: request.shipment.externalId };
  if (request.shipment.barcode) return { barcode: request.shipment.barcode };
  if (request.shipment.invoice) return { invoice: request.shipment.invoice };
  throw AppError.conflict('The original shipment has no package identifier');
}

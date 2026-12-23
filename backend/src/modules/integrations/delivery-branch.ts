import { AppError } from '../../common/errors/AppError.js';
import type { PrismaClient } from '../../database/prisma.js';
import { isErpBranchId } from './inbuco.order-payload.js';
import { shippingBranchIdOf } from './shipping-quote.service.js';

type BranchReader = Pick<PrismaClient, 'branch'>;

/**
 * The INBUCO branch a DELIVERY order is sent to as `order.created.branch_id`.
 *
 * Confirmation no longer requires a Logestechs quote, so the branch no longer comes from the quote form. Resolution:
 *  1. a shipping branch already stored on the order's shipment configuration (an optional, earlier carrier quote), else
 *  2. the INBUCO default branch (`branches.is_default`, synced from INBUCO), else
 *  3. the only active INBUCO branch, when exactly one exists.
 * Otherwise confirmation is refused with MISSING_DELIVERY_BRANCH. The caller still validates that the branch is active
 * and carries an INBUCO id.
 */
export async function resolveDeliveryBranchId(
  db: BranchReader,
  shipment: { configuration: unknown } | null | undefined,
): Promise<string> {
  const configured = shippingBranchIdOf(shipment);
  if (configured) return configured;
  const candidates = (await db.branch.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, isDefault: true, erpExternalId: true },
    take: 200,
  })).filter((branch) => isErpBranchId(branch.erpExternalId));
  const preferred = candidates.find((branch) => branch.isDefault) ?? (candidates.length === 1 ? candidates[0] : undefined);
  if (!preferred) {
    throw AppError.badRequest(
      'No INBUCO delivery branch is available: mark one active INBUCO branch as the default branch in INBUCO and sync branches',
      { reason: 'MISSING_DELIVERY_BRANCH' },
    );
  }
  return preferred.id;
}

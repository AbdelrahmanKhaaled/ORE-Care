import type { AccountDeletionStatus } from '../../generated/prisma/enums.js';
import type { BlockingOrder } from './account-deletion.repository.js';

/** What the customer sees: no administrator ids, no IP address. */
export interface CustomerDeletionRequestView {
  id: string;
  status: AccountDeletionStatus;
  blockingOrderCount: number;
  blockingOrders: BlockingOrder[];
  lastEvaluatedAt: Date | null;
  requestedAt: Date;
  resolvedAt: Date | null;
  resolutionReason: string | null;
  /** true while the customer may still withdraw the request. */
  cancellable: boolean;
}

export type DeletionRequestOutcome =
  | { deleted: true; deletedAt: Date; request?: undefined }
  | { deleted: false; request: CustomerDeletionRequestView; deletedAt?: undefined };

export interface AdminDeletionRequestView extends CustomerDeletionRequestView {
  userId: string;
  customer: { id: string; fullName: string; phoneE164: string; email: string | null; accountDeleted: boolean };
  requestedIp: string | null;
  approvedAt: Date | null;
  approvedBy: string | null;
  resolvedBy: string | null;
  updatedAt: Date;
}

import { ReturnReason, ReturnResolution, ReturnShippingBearer } from '../../generated/prisma/enums.js';

/**
 * Return rules taken from docs/legal/ORE_Care_Policies_KSA.docx, section 1 (Refund Policy), and ONLY what is unambiguous there.
 *
 *  1.1 withdrawal right: 3 days from receipt, unused product        \
 *  1.2 request within 2 days of receipt                              } CONFLICT: not enforced (see docs/api/returns.md)
 *  1.3 defective / damaged / non-conforming: report within [24] h    /  (placeholder)
 *  1.7 replacement within 7 days                                    /
 *  1.2 personal-hygiene and skin-care products: no return           -> an administrator confirms it on approval
 *  1.5 shipping: change of mind = customer; defect or our error = store
 *  1.3 defective, damaged or non-conforming: replacement OR full refund
 */
export const RETURN_REASON_CODES = Object.values(ReturnReason) as [ReturnReason, ...ReturnReason[]];
export const RETURN_RESOLUTIONS = Object.values(ReturnResolution) as [ReturnResolution, ...ReturnResolution[]];

/** 1.5. DEFECTIVE / DAMAGED / WRONG_ITEM are the "defective, damaged, non-conforming to the order" cases of 1.3. */
export function shippingBearerFor(reason: ReturnReason): ReturnShippingBearer {
  return reason === ReturnReason.CHANGE_OF_MIND ? ReturnShippingBearer.CUSTOMER : ReturnShippingBearer.STORE;
}

/** Policy points the administrator must decide; stored on the request (`policy_flags`) and never decided by the code. */
export interface PolicyFlags {
  /** Hours between delivery and the request. The window itself is not enforced (1.1 / 1.2 / 1.3 / 1.7 disagree). */
  elapsedHoursSinceDelivery: number | null;
  returnWindow: 'UNRESOLVED_POLICY_CONFLICT';
  /** 1.2 excludes personal-hygiene and skin-care products from change-of-mind returns; only an administrator can tell. */
  personalCareExclusion: 'ADMIN_MUST_CONFIRM' | 'NOT_APPLICABLE_TO_DEFECT_CLAIMS';
  /** 1.3 asks for photos within [24] h; the backend stores no evidence. */
  evidence: 'NOT_COLLECTED';
}

export function buildPolicyFlags(reason: ReturnReason, deliveredAt: Date | null, now: Date): PolicyFlags {
  return {
    elapsedHoursSinceDelivery: deliveredAt ? Math.max(0, Math.floor((now.getTime() - deliveredAt.getTime()) / 3_600_000)) : null,
    returnWindow: 'UNRESOLVED_POLICY_CONFLICT',
    personalCareExclusion: reason === ReturnReason.CHANGE_OF_MIND ? 'ADMIN_MUST_CONFIRM' : 'NOT_APPLICABLE_TO_DEFECT_CLAIMS',
    evidence: 'NOT_COLLECTED',
  };
}

/** Masks a payout destination for display: only the last four characters. */
export function maskPayoutDestination(destination: string): string {
  const compact = destination.replace(/\s+/g, '');
  return `•••• ${compact.slice(-4)}`;
}

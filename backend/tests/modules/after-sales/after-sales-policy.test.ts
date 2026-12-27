import { describe, expect, it } from 'vitest';

import {
  DEFAULT_POLICY,
  evaluateOrder,
  governingAction,
  netUnitCents,
  resolvePolicy,
  type PolicyOrder,
} from '@/modules/after-sales/after-sales-policy.js';

const DAY = 86_400_000;
const RECEIVED = new Date('2026-12-20T10:00:00.000Z');
const at = (offsetMs: number) => new Date(RECEIVED.getTime() + offsetMs);

const order = (over: Partial<PolicyOrder> = {}): PolicyOrder => ({
  id: 'o1', status: 'DELIVERED', fulfillmentType: 'DELIVERY', currency: 'SAR', placedAt: new Date('2026-12-15T08:00:00Z'),
  confirmedAt: new Date('2026-12-15T09:00:00Z'), receivedAt: RECEIVED, receivedAtSource: 'RECEIVED_AT', handedOverAt: new Date('2026-12-18T08:00:00Z'),
  expectedDeliveryAt: null, finalizedAt: null, canConfirmReceipt: true, payment: { method: 'CASH_ON_DELIVERY', status: 'PAID', amount: 125 },
  subtotalAmount: 100, discountAmount: 10, loyaltyDiscountAmount: 0,
  items: [
    { id: 'a', productName: 'Serum', sizeLabel: null, imageUrl: null, unitPrice: 60, quantity: 1 },
    { id: 'b', productName: 'Cleanser', sizeLabel: null, imageUrl: null, unitPrice: 20, quantity: 2 },
  ],
  requests: [], liveLegacyReturn: false, ...over,
});

describe('after-sales policy engine (KSA v1.1 draft)', () => {
  it('is a versioned draft and never auto-approves the unresolved change-of-mind window (2 vs 3 days)', () => {
    const result = evaluateOrder(order(), DEFAULT_POLICY, at(DAY));
    expect(result).toMatchObject({ policyVersion: 'KSA-v1.1-draft', policyStatus: 'DRAFT_PENDING_LEGAL_REVIEW' });
    expect(result.actions.returnForRefund).toMatchObject({ status: 'REQUIRES_MANUAL_REVIEW', deadline: null,
      reasons: expect.arrayContaining(['RETURN_WINDOW_CONFLICT_2_VS_3_DAYS', 'PERSONAL_CARE_EXCLUSION_TO_CONFIRM']) });
    expect(result.actions.returnForRefund.candidateDeadlines).toEqual([at(2 * DAY).toISOString(), at(3 * DAY).toISOString()]);
  });

  it('does not reject a request outside every draft window: it is flagged for review (never an automatic rejection)', () => {
    const result = evaluateOrder(order(), DEFAULT_POLICY, at(10 * DAY));
    expect(result.actions.returnForRefund.status).toBe('REQUIRES_MANUAL_REVIEW');
    expect(result.actions.returnForRefund.reasons).toContain('OUTSIDE_ALL_DRAFT_WINDOWS');
  });

  it('rejects an expired window only once the business resolved AND enforces it, with the localized expiry message', () => {
    const policy = resolvePolicy({ changeOfMind: { windowDays: 3, enforcement: 'ENFORCE', personalCareExclusion: 'OFF' } });
    const expired = evaluateOrder(order(), policy, at(3 * DAY + 1000)).actions.returnForRefund;
    expect(expired).toMatchObject({ status: 'INELIGIBLE', reasons: ['RETURN_WINDOW_EXPIRED'], deadline: at(3 * DAY).toISOString(), remainingSeconds: 0 });
    expect(expired.message).toEqual({
      en: 'The applicable return request period for this order has expired.',
      ar: 'انتهت المدة المتاحة لتقديم طلب الاسترجاع وفقًا لسياسة الاسترجاع والاستبدال المطبقة على طلبك.',
    });
    const inside = evaluateOrder(order(), policy, at(DAY)).actions.returnForRefund;
    expect(inside).toMatchObject({ status: 'ELIGIBLE', remainingSeconds: 2 * 86_400 });
  });

  it('anchors every window on the actual receipt, never on the (later) automatic completion', () => {
    const completedLater = order({ finalizedAt: at(DAY), canConfirmReceipt: false });
    const policy = resolvePolicy({ changeOfMind: { windowDays: 3, enforcement: 'ENFORCE', personalCareExclusion: 'OFF' } });
    expect(evaluateOrder(completedLater, policy, at(2 * DAY)).actions.returnForRefund.deadline).toBe(at(3 * DAY).toISOString());
  });

  it('a delivered order still awaiting the automatic completion can report issues and confirm receipt', () => {
    const result = evaluateOrder(order(), DEFAULT_POLICY, at(3_600_000));
    expect(result.actions.defectReport).toMatchObject({ status: 'ELIGIBLE', requiresEvidence: true, deadline: at(DAY).toISOString() });
    expect(result.actions.confirmReceipt.status).toBe('ELIGIBLE');
  });

  it('never rejects a late defect report (the 24 h is a request without prejudice to statutory rights)', () => {
    const late = evaluateOrder(order(), DEFAULT_POLICY, at(5 * DAY)).actions.defectReport;
    expect(late).toMatchObject({ status: 'REQUIRES_MANUAL_REVIEW', reasons: ['LATE_DEFECT_REPORT'], requiresEvidence: true });
  });

  it('exchange: eligible inside 7 days, manual review after (draft), refused only when enforced', () => {
    expect(evaluateOrder(order(), DEFAULT_POLICY, at(6 * DAY)).actions.exchange.status).toBe('ELIGIBLE');
    expect(evaluateOrder(order(), DEFAULT_POLICY, at(8 * DAY)).actions.exchange.status).toBe('REQUIRES_MANUAL_REVIEW');
    const enforced = resolvePolicy({ exchange: { windowDays: 7, enforcement: 'ENFORCE' } });
    expect(evaluateOrder(order(), enforced, at(8 * DAY)).actions.exchange.status).toBe('INELIGIBLE');
  });

  it('returns are only for received orders; missing historical timestamps go to manual review (never invented)', () => {
    expect(evaluateOrder(order({ status: 'OUT_FOR_DELIVERY' }), DEFAULT_POLICY, at(0)).actions.returnForRefund)
      .toMatchObject({ status: 'INELIGIBLE', reasons: ['ORDER_NOT_RECEIVED'] });
    expect(evaluateOrder(order({ receivedAt: null, receivedAtSource: null }), DEFAULT_POLICY, at(0)).actions.defectReport)
      .toMatchObject({ status: 'REQUIRES_MANUAL_REVIEW', reasons: ['MISSING_RECEIPT_TIMESTAMP'] });
  });

  it('computes remaining quantities from active requests (rejected requests give units back) and detects conflicts', () => {
    const requests = [
      { id: 'r1', status: 'REQUESTED', requestType: 'REFUND', items: [{ orderItemId: 'b', quantity: 1 }] },
      { id: 'r2', status: 'REJECTED', requestType: 'REFUND', items: [{ orderItemId: 'a', quantity: 1 }] },
      { id: 'r3', status: 'EXCHANGED', requestType: 'EXCHANGE', items: [{ orderItemId: 'a', quantity: 1 }] },
    ];
    const result = evaluateOrder(order({ requests }), DEFAULT_POLICY, at(DAY));
    expect(result.items.map((i) => [i.orderItemId, i.maxReturnableQuantity])).toEqual([['a', 0], ['b', 1]]);
    const all = [...requests, { id: 'r4', status: 'APPROVED', requestType: 'REFUND', items: [{ orderItemId: 'b', quantity: 1 }] }];
    expect(evaluateOrder(order({ requests: all }), DEFAULT_POLICY, at(DAY)).actions.returnForRefund.status).toBe('CONFLICTING_REQUEST');
    expect(evaluateOrder(order({ liveLegacyReturn: true }), DEFAULT_POLICY, at(DAY)).actions.exchange.status).toBe('CONFLICTING_REQUEST');
  });

  it('allocates order-level discounts to the per-unit refund (VAT already inside the stored prices, never added)', () => {
    // 100 subtotal - 10 coupon = 90 paid for products -> ratio 0.9
    expect(netUnitCents({ subtotalAmount: 100, discountAmount: 10, loyaltyDiscountAmount: 0 }, 60)).toBe(5400);
    const result = evaluateOrder(order(), DEFAULT_POLICY, at(DAY));
    expect(result.items[0]!.estimatedRefundPerUnit).toBe(54);
    // product value 90, paid 125 (incl. shipping + COD fee): the product value is the ceiling (fees: decision pending)
    expect(result.estimatedRefundableAmount).toBe(90);
  });

  it('refunds nothing that was never collected (unpaid cash on delivery)', () => {
    const unpaid = order({ payment: { method: 'CASH_ON_DELIVERY', status: 'PENDING', amount: 125 } });
    const result = evaluateOrder(unpaid, DEFAULT_POLICY, at(DAY));
    expect(result.actions.returnForRefund).toMatchObject({ status: 'INELIGIBLE', reasons: ['PAYMENT_NOT_PAID'] });
    expect(result.estimatedRefundableAmount).toBe(0);
  });

  describe('cancellation (5.1 / 5.2 / 5.3)', () => {
    it.each([
      ['PENDING', null, 'ELIGIBLE'], ['CONFIRMED', null, 'ELIGIBLE'], ['PREPARING', null, 'ELIGIBLE'],
      // A created (registered) shipment is not a handover; the verified carrier possession is.
      ['PREPARING', new Date('2026-12-18T08:00:00Z'), 'INELIGIBLE'], ['OUT_FOR_DELIVERY', null, 'INELIGIBLE'],
      ['DELIVERED', null, 'INELIGIBLE'], ['CANCELLED', null, 'INELIGIBLE'], ['READY_FOR_PICKUP', null, 'INELIGIBLE'],
    ] as const)('%s (handed over: %s) -> %s', (status, handedOverAt, expected) => {
      expect(evaluateOrder(order({ status, handedOverAt }), DEFAULT_POLICY, at(0)).actions.cancel.status).toBe(expected);
    });

    it('a delay beyond 21 days from the contract (confirmation) opens a cancellation request for manual review (force majeure)', () => {
      const late = order({ status: 'OUT_FOR_DELIVERY', confirmedAt: new Date('2026-11-01T09:00:00Z') });
      expect(evaluateOrder(late, DEFAULT_POLICY, new Date('2026-11-22T09:00:01Z')).actions.delayCancellation)
        .toMatchObject({ status: 'REQUIRES_MANUAL_REVIEW', reasons: expect.arrayContaining(['FORCE_MAJEURE_EXCEPTION_TO_ASSESS']) });
      expect(evaluateOrder(late, DEFAULT_POLICY, new Date('2026-11-21T09:00:00Z')).actions.delayCancellation.status).toBe('INELIGIBLE');
    });

    it('data correction is a customer-service path within 24 hours and before shipping', () => {
      const fresh = order({ status: 'CONFIRMED', handedOverAt: null, placedAt: new Date('2026-12-20T08:00:00Z') });
      expect(evaluateOrder(fresh, DEFAULT_POLICY, new Date('2026-12-20T20:00:00Z')).actions.dataCorrection)
        .toMatchObject({ status: 'REQUIRES_MANUAL_REVIEW', channel: 'CUSTOMER_SERVICE' });
      expect(evaluateOrder(fresh, DEFAULT_POLICY, new Date('2026-12-21T09:00:00Z')).actions.dataCorrection.status).toBe('INELIGIBLE');
    });
  });

  it('routes a submission to the governing rule (defect reasons -> 1.3, exchange -> 1.7, change of mind -> 1.1/1.2, delay -> 5.3)', () => {
    const result = evaluateOrder(order(), DEFAULT_POLICY, at(DAY));
    expect(governingAction(result, 'REFUND', 'DAMAGED').key).toBe('defectReport');
    expect(governingAction(result, 'EXCHANGE', 'CHANGE_OF_MIND').key).toBe('exchange');
    expect(governingAction(result, 'REFUND', 'CHANGE_OF_MIND').key).toBe('returnForRefund');
    expect(governingAction(result, 'CANCELLATION', null).key).toBe('delayCancellation');
  });

  it('ignores an invalid stored override (the versioned defaults are safer)', () => {
    expect(resolvePolicy({ changeOfMind: { windowDays: -4 } })).toEqual(DEFAULT_POLICY);
    expect(resolvePolicy('nonsense')).toEqual(DEFAULT_POLICY);
  });
});

import { z } from 'zod';

/**
 * Centralized, versioned after-sales policy engine (cancellation, returns, exchanges, defect reports, delay cancellation,
 * receipt confirmation, data correction). PURE: no I/O. Used by the customer eligibility API, request submission (server-side
 * revalidation), administrator views and the automatic completion.
 *
 * Source: docs/references/order-lifecycle/ORE_Care_Policies_KSA_v1.1.docx — "مسودة للمراجعة القانونية – الإصدار 1.1" (a KSA
 * legal-review DRAFT, not an approved policy). Rules are therefore classified:
 *  - VERIFIED: unambiguous in the document and already enforced by the existing system (e.g. no direct cancellation after
 *    handover, 5.1/5.2; returns only after receipt; quantities never above what was bought) -> may yield INELIGIBLE;
 *  - UNRESOLVED / DRAFT: conflicting or placeholder values (2 vs 3 days, the personal-care exclusion that covers the whole
 *    catalogue, [24] h, [15] days, [_7_] business days, force majeure) -> REQUIRES_MANUAL_REVIEW, never an automatic rejection.
 * An administrator can resolve a rule through the `after_sales.policy` app setting (validated override) once the business and
 * legal decisions are made (docs/order-lifecycle/POLICY_DECISIONS_REQUIRED.md).
 */

export const POLICY_SETTING_KEY = 'after_sales.policy';

export const policyConfigSchema = z.object({
  version: z.string().min(1).max(40),
  approvalStatus: z.enum(['DRAFT_PENDING_LEGAL_REVIEW', 'APPROVED']),
  changeOfMind: z.object({
    /** null: unresolved (1.1 says 3 days, 1.2 says 2 days). A number resolves it. */
    windowDays: z.number().int().min(1).max(60).nullable(),
    /** REVIEW: outside / undecided windows go to manual review. ENFORCE: an expired resolved window is INELIGIBLE. */
    enforcement: z.enum(['REVIEW', 'ENFORCE']),
    /** 1.2 personal-hygiene / skin-care exclusion. REVIEW: an administrator confirms per request. ENFORCE: refused. OFF: ignored. */
    personalCareExclusion: z.enum(['REVIEW', 'ENFORCE', 'OFF']),
  }),
  defect: z.object({
    /** 1.3 "[24]" hours requested reporting window (a request, without prejudice to statutory rights: never an expiry). */
    reportWithinHours: z.number().int().min(1).max(24 * 60),
    /** Photos are asked for by 1.3. */
    evidenceRequired: z.boolean(),
  }),
  exchange: z.object({
    windowDays: z.number().int().min(1).max(60),
    enforcement: z.enum(['REVIEW', 'ENFORCE']),
  }),
  /** 1.6 "[15]" days after receipt and inspection of the returned product (SLA indicator only). */
  refundSlaDays: z.number().int().min(1).max(90),
  /** 5.1 "[_7_]" business days (SLA indicator only; the business-day calendar is undecided). */
  cancellationRefundBusinessDays: z.number().int().min(1).max(60),
  delayCancellation: z.object({ thresholdDays: z.number().int().min(1).max(120) }),
  /** 3.4: correction within 24 hours of sending the order and before shipping. */
  dataCorrectionHours: z.number().int().min(1).max(240),
});
export type PolicyConfig = z.infer<typeof policyConfigSchema>;

export const DEFAULT_POLICY: PolicyConfig = {
  version: 'KSA-v1.1-draft',
  approvalStatus: 'DRAFT_PENDING_LEGAL_REVIEW',
  changeOfMind: { windowDays: null, enforcement: 'REVIEW', personalCareExclusion: 'REVIEW' },
  defect: { reportWithinHours: 24, evidenceRequired: true },
  exchange: { windowDays: 7, enforcement: 'REVIEW' },
  refundSlaDays: 15,
  cancellationRefundBusinessDays: 7,
  delayCancellation: { thresholdDays: 21 },
  dataCorrectionHours: 24,
};

/** Candidate change-of-mind windows of the draft (1.2: 2 days; 1.1 and 5.2: 3 days). */
export const CHANGE_OF_MIND_CANDIDATE_DAYS = [2, 3] as const;

/** Merges a stored (partial) override onto the defaults; an invalid override is ignored (defaults are safer). */
export function resolvePolicy(override: unknown): PolicyConfig {
  if (!override || typeof override !== 'object') return DEFAULT_POLICY;
  const o = override as Record<string, unknown>;
  const merged = {
    ...DEFAULT_POLICY, ...o,
    changeOfMind: { ...DEFAULT_POLICY.changeOfMind, ...(o.changeOfMind as object | undefined) },
    defect: { ...DEFAULT_POLICY.defect, ...(o.defect as object | undefined) },
    exchange: { ...DEFAULT_POLICY.exchange, ...(o.exchange as object | undefined) },
    delayCancellation: { ...DEFAULT_POLICY.delayCancellation, ...(o.delayCancellation as object | undefined) },
  };
  const parsed = policyConfigSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_POLICY;
}

// ------------------------------------------------------------------------------------------------------------------
// Evaluation
// ------------------------------------------------------------------------------------------------------------------

export type EligibilityStatus = 'ELIGIBLE' | 'INELIGIBLE' | 'REQUIRES_MANUAL_REVIEW' | 'MISSING_INFORMATION' | 'CONFLICTING_REQUEST';
export type Localized = { en: string; ar: string };

export interface ActionEligibility {
  status: EligibilityStatus;
  /** Policy sections the decision rests on. */
  rules: string[];
  /** Determinable deadline (ISO) or null. */
  deadline: string | null;
  remainingSeconds: number | null;
  /** When the deadline is not determinable because the policy is unresolved: the candidate deadlines. */
  candidateDeadlines?: string[];
  requiresEvidence?: boolean;
  /** Customer message (localized). Expiry wording is used ONLY for an unambiguous, enforced rule. */
  message: Localized | null;
  /** Machine-readable manual-review / rejection reasons. */
  reasons: string[];
  /** Where the customer completes the action when there is no self-service endpoint. */
  channel?: 'APP' | 'CUSTOMER_SERVICE';
}

export type ReturnReasonCode = 'CHANGE_OF_MIND' | 'DEFECTIVE' | 'DAMAGED' | 'WRONG_ITEM';
export const DEFECT_REASONS: ReadonlySet<string> = new Set(['DEFECTIVE', 'DAMAGED', 'WRONG_ITEM']);

export interface PolicyOrderItem {
  id: string;
  productName: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
}

export interface PolicyRequest {
  id: string;
  status: string;
  requestType: string;
  items: Array<{ orderItemId: string; quantity: number }>;
}

export interface PolicyOrder {
  id: string;
  status: string;
  fulfillmentType: 'DELIVERY' | 'PICKUP';
  currency: string;
  placedAt: Date;
  /** First CONFIRMED transition time (contract conclusion, 6.5) or null. */
  confirmedAt: Date | null;
  /** Actual receipt (see orders.received_at) with legacy fallbacks resolved by the caller, or null when unknown. */
  receivedAt: Date | null;
  /** RECEIVED_AT (lifecycle field) or a historical, really recorded event for orders delivered before it existed. Never invented. */
  receivedAtSource: 'RECEIVED_AT' | 'RECORDED_DELIVERY' | 'PICKUP_COLLECTION' | 'LEGACY_COMPLETED_AT' | null;
  handedOverAt: Date | null;
  expectedDeliveryAt: Date | null;
  finalizedAt: Date | null;
  canConfirmReceipt: boolean;
  payment: { method: string; status: string; amount: number } | null;
  subtotalAmount: number;
  discountAmount: number;
  loyaltyDiscountAmount: number;
  items: PolicyOrderItem[];
  requests: PolicyRequest[];
  /** A whole-order return request of the legacy flow that is still live. */
  liveLegacyReturn: boolean;
}

/** Requests that hold units: only a rejection gives them back. */
export const ACTIVE_REQUEST_STATUSES = ['REQUESTED', 'APPROVED', 'PROCESSING', 'REFUNDED', 'FAILED', 'UNKNOWN', 'EXCHANGED'];
/** Requests still waiting for a decision or an operation (a "pending" conflict / an open dispute). */
export const OPEN_REQUEST_STATUSES = ['REQUESTED', 'APPROVED', 'PROCESSING', 'FAILED', 'UNKNOWN'];

const DAY = 86_400_000;
const iso = (date: Date | null) => (date ? date.toISOString() : null);
const remaining = (deadline: Date | null, now: Date) => (deadline ? Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000)) : null);

const M = {
  notReceived: { en: 'This option becomes available after you receive your order.', ar: 'يتاح هذا الخيار بعد استلامك للطلب.' },
  cancelAllowed: { en: 'You can cancel this order free of charge before it is handed to the shipping company.', ar: 'يمكنك إلغاء الطلب دون أي رسوم قبل تسليمه لشركة الشحن.' },
  cancelAfterHandover: { en: 'This order has already been handed to the shipping company and can no longer be cancelled directly. You can request a return after you receive it.', ar: 'تم تسليم الطلب لشركة الشحن ولا يمكن إلغاؤه مباشرة، ويمكنك طلب الإرجاع بعد استلامه.' },
  cancelFinished: { en: 'This order is already completed or cancelled.', ar: 'هذا الطلب مكتمل أو ملغى بالفعل.' },
  cancelReadyForPickup: { en: 'This order is ready at the branch and can no longer be cancelled in the app. Please contact customer service.', ar: 'طلبك جاهز في الفرع ولا يمكن إلغاؤه من التطبيق. يرجى التواصل مع خدمة العملاء.' },
  delayReview: { en: 'Your order is delayed beyond the period in the cancellation policy. You can request a cancellation; our team will review it.', ar: 'تأخر طلبك أكثر من المدة المحددة في سياسة الإلغاء. يمكنك تقديم طلب إلغاء وسيقوم فريقنا بمراجعته.' },
  delayNotYet: { en: 'Delay cancellation is available only when delivery is delayed beyond the policy period.', ar: 'يتاح الإلغاء بسبب التأخير فقط عند تجاوز مدة التأخير المحددة في السياسة.' },
  returnReview: { en: 'Your return request will be reviewed by our team according to the return and exchange policy.', ar: 'ستتم مراجعة طلب الإرجاع من فريقنا وفقًا لسياسة الاسترجاع والاستبدال.' },
  returnExpired: { en: 'The applicable return request period for this order has expired.', ar: 'انتهت المدة المتاحة لتقديم طلب الاسترجاع وفقًا لسياسة الاسترجاع والاستبدال المطبقة على طلبك.' },
  exchangeExpired: { en: 'The applicable exchange period for this order has expired.', ar: 'انتهت المدة المتاحة لطلب الاستبدال وفقًا لسياسة الاسترجاع والاستبدال المطبقة على طلبك.' },
  personalCare: { en: 'Personal-care and skin-care products cannot be returned once received.', ar: 'لا يُقبل إرجاع منتجات النظافة الشخصية والعناية بالبشرة بعد استلامها.' },
  defectEvidence: { en: 'Please attach photos showing the problem.', ar: 'يرجى إرفاق صور توضح المشكلة.' },
  defectAllowed: { en: 'You can report a defective, damaged or incorrect product. Please attach photos showing the problem.', ar: 'يمكنك الإبلاغ عن منتج معيب أو تالف أو مخالف للطلب، مع إرفاق صور توضح المشكلة.' },
  defectLate: { en: 'Your report will be reviewed by our team. Reporting after the requested period does not affect your statutory rights.', ar: 'ستتم مراجعة البلاغ من فريقنا، ولا يخل الإبلاغ بعد المدة المطلوبة بحقوقك النظامية.' },
  nothingLeft: { en: 'Every item of this order is already covered by a request.', ar: 'جميع منتجات هذا الطلب مشمولة بطلبات سابقة.' },
  pendingRequest: { en: 'You already have a request under review for this order.', ar: 'لديك طلب قيد المراجعة لهذا الطلب بالفعل.' },
  legacyReturn: { en: 'A return request already exists for this order.', ar: 'يوجد طلب إرجاع سابق لهذا الطلب.' },
  notPaid: { en: 'Nothing was paid for this order, so there is nothing to refund.', ar: 'لم يتم دفع أي مبلغ لهذا الطلب، لذلك لا يوجد مبلغ لاسترداده.' },
  missingReceipt: { en: 'Your request will be reviewed by our team.', ar: 'ستتم مراجعة طلبك من فريقنا.' },
  confirmReceipt: { en: 'Confirm that you received your order.', ar: 'أكّد استلامك للطلب.' },
  correction: { en: 'Contact customer service within 24 hours of placing the order, before it is shipped, to correct its details.', ar: 'تواصل مع خدمة العملاء خلال 24 ساعة من إرسال الطلب وقبل شحنه لتصحيح بياناته.' },
  correctionClosed: { en: 'Order details can no longer be corrected.', ar: 'لم يعد بالإمكان تصحيح بيانات الطلب.' },
} satisfies Record<string, Localized>;

export const REASON_CODE_LABELS: Record<ReturnReasonCode, Localized> = {
  CHANGE_OF_MIND: { en: 'Changed my mind', ar: 'غيرت رأيي' },
  DEFECTIVE: { en: 'Defective product', ar: 'منتج معيب' },
  DAMAGED: { en: 'Damaged on arrival', ar: 'وصل تالفًا' },
  WRONG_ITEM: { en: 'Wrong or non-conforming item', ar: 'منتج خاطئ أو مخالف للطلب' },
};

const action = (status: EligibilityStatus, rules: string[], message: Localized | null, extra: Partial<ActionEligibility> = {}): ActionEligibility =>
  ({ status, rules, deadline: null, remainingSeconds: null, message, reasons: [], ...extra });

export interface ItemEligibility {
  orderItemId: string;
  productName: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  claimedQuantity: number;
  /** Units no active request holds (the ceiling of a new return / exchange request). */
  maxReturnableQuantity: number;
  maxExchangeableQuantity: number;
  /** Paid value of one unit after the order-level coupon and loyalty discounts (VAT included, as stored). */
  estimatedRefundPerUnit: number;
  /** 1.2 personal-care exclusion cannot be determined from the catalogue (no product classification). */
  restrictions: string[];
}

export interface OrderEligibility {
  orderId: string;
  policyVersion: string;
  policyStatus: PolicyConfig['approvalStatus'];
  evaluatedAt: string;
  receipt: { receivedAt: string | null; source: PolicyOrder['receivedAtSource'] };
  actions: {
    cancel: ActionEligibility;
    delayCancellation: ActionEligibility;
    returnForRefund: ActionEligibility;
    defectReport: ActionEligibility;
    exchange: ActionEligibility;
    confirmReceipt: ActionEligibility;
    dataCorrection: ActionEligibility;
  };
  items: ItemEligibility[];
  reasonCodes: Array<{ code: ReturnReasonCode; label: Localized; requiresEvidence: boolean; kind: 'CHANGE_OF_MIND' | 'DEFECT' }>;
  currency: string;
  paidAmount: number;
  /** Product value still refundable (paid product value minus every active request); fees are not included (decision pending). */
  estimatedRefundableAmount: number;
  refundSlaDays: number;
}

/** Cents of the paid product value per unit: line price scaled by the order-level coupon and loyalty discounts. */
export function netUnitCents(order: Pick<PolicyOrder, 'subtotalAmount' | 'discountAmount' | 'loyaltyDiscountAmount'>, unitPrice: number): number {
  const subtotal = Math.round(order.subtotalAmount * 100);
  const net = Math.max(0, subtotal - Math.round(order.discountAmount * 100) - Math.round(order.loyaltyDiscountAmount * 100));
  const ratio = subtotal > 0 ? net / subtotal : 0;
  return Math.round(Math.round(unitPrice * 100) * ratio);
}

function claimedByItem(order: PolicyOrder): Map<string, number> {
  const claimed = new Map<string, number>();
  for (const request of order.requests) {
    if (!ACTIVE_REQUEST_STATUSES.includes(request.status) || request.requestType === 'CANCELLATION') continue;
    for (const line of request.items) claimed.set(line.orderItemId, (claimed.get(line.orderItemId) ?? 0) + line.quantity);
  }
  return claimed;
}

const RECEIVED = ['DELIVERED', 'PICKED_UP'];
const CANCELLABLE = ['PENDING', 'CONFIRMED', 'PREPARING'];

export function evaluateOrder(order: PolicyOrder, policy: PolicyConfig, now: Date): OrderEligibility {
  const claimed = claimedByItem(order);
  const received = RECEIVED.includes(order.status);
  const hasOpenRequest = order.requests.some((r) => OPEN_REQUEST_STATUSES.includes(r.status));
  const items: ItemEligibility[] = order.items.map((item) => {
    const left = Math.max(0, item.quantity - (claimed.get(item.id) ?? 0));
    return {
      orderItemId: item.id, productName: item.productName, sizeLabel: item.sizeLabel, imageUrl: item.imageUrl, unitPrice: item.unitPrice,
      quantity: item.quantity, claimedQuantity: claimed.get(item.id) ?? 0, maxReturnableQuantity: received ? left : 0,
      maxExchangeableQuantity: received ? left : 0, estimatedRefundPerUnit: netUnitCents(order, item.unitPrice) / 100,
      restrictions: policy.changeOfMind.personalCareExclusion === 'OFF' ? [] : ['PERSONAL_CARE_EXCLUSION_UNDETERMINED'],
    };
  });
  const anyLeft = items.some((item) => item.maxReturnableQuantity > 0);
  const paid = order.payment?.status === 'PAID';
  const paidCents = paid && order.payment ? Math.round(order.payment.amount * 100) : 0;
  const activeRefundCents = order.requests
    .filter((r) => ACTIVE_REQUEST_STATUSES.includes(r.status) && r.requestType === 'REFUND')
    .reduce((sum, r) => sum + r.items.reduce((acc, line) => {
      const item = order.items.find((i) => i.id === line.orderItemId);
      return acc + (item ? netUnitCents(order, item.unitPrice) * line.quantity : 0);
    }, 0), 0);
  const productCents = order.items.reduce((sum, item) => sum + netUnitCents(order, item.unitPrice) * item.quantity, 0);
  const refundableCents = Math.max(0, Math.min(paidCents, productCents) - activeRefundCents);

  const receipt = order.receivedAt;

  // ---- 5.1 / 5.2 cancellation ---------------------------------------------------------------------------------
  let cancel: ActionEligibility;
  if (order.status === 'CANCELLED' || RECEIVED.includes(order.status)) cancel = action('INELIGIBLE', ['5.1', '5.2'], M.cancelFinished, { reasons: ['ORDER_FINISHED'] });
  else if (order.handedOverAt || order.status === 'OUT_FOR_DELIVERY') cancel = action('INELIGIBLE', ['5.2'], M.cancelAfterHandover, { reasons: ['HANDED_TO_CARRIER'] });
  else if (order.status === 'READY_FOR_PICKUP') cancel = action('INELIGIBLE', ['5.1'], M.cancelReadyForPickup, { reasons: ['READY_AT_BRANCH'], channel: 'CUSTOMER_SERVICE' });
  else if (CANCELLABLE.includes(order.status)) cancel = action('ELIGIBLE', ['5.1'], M.cancelAllowed, { channel: 'APP' });
  else cancel = action('INELIGIBLE', ['5.1'], null, { reasons: ['UNKNOWN_STATUS'] });

  // ---- 4.3 / 5.3 delay cancellation (force majeure exception: always reviewed) --------------------------------------
  let delayCancellation: ActionEligibility;
  const delayAnchor = order.confirmedAt;
  const delayDeadline = delayAnchor ? new Date(delayAnchor.getTime() + policy.delayCancellation.thresholdDays * DAY) : null;
  if (order.status === 'CANCELLED' || received) delayCancellation = action('INELIGIBLE', ['4.3', '5.3'], null, { reasons: ['ORDER_FINISHED'] });
  else if (!delayDeadline || now.getTime() <= delayDeadline.getTime()) {
    delayCancellation = action('INELIGIBLE', ['4.3', '5.3'], M.delayNotYet, { reasons: [delayAnchor ? 'NOT_DELAYED_YET' : 'NOT_CONFIRMED'],
      ...(delayDeadline && { deadline: null }) });
  } else if (hasOpenRequest && order.requests.some((r) => r.requestType === 'CANCELLATION' && OPEN_REQUEST_STATUSES.includes(r.status))) {
    delayCancellation = action('CONFLICTING_REQUEST', ['5.3'], M.pendingRequest, { reasons: ['PENDING_CANCELLATION_REQUEST'] });
  } else {
    delayCancellation = action('REQUIRES_MANUAL_REVIEW', ['4.3', '5.3'], M.delayReview, {
      reasons: ['FORCE_MAJEURE_EXCEPTION_TO_ASSESS', 'DELAY_ANCHOR_INTERPRETATION'], channel: 'APP' });
  }

  // ---- shared preconditions of return / exchange / defect ----------------------------------------------------------
  const precondition = (rules: string[], needsPayment: boolean): ActionEligibility | null => {
    if (!received) return action('INELIGIBLE', rules, M.notReceived, { reasons: ['ORDER_NOT_RECEIVED'] });
    if (order.liveLegacyReturn) return action('CONFLICTING_REQUEST', rules, M.legacyReturn, { reasons: ['LEGACY_RETURN_EXISTS'] });
    if (needsPayment && !paid) return action('INELIGIBLE', rules, M.notPaid, { reasons: ['PAYMENT_NOT_PAID'] });
    if (!anyLeft) return hasOpenRequest
      ? action('CONFLICTING_REQUEST', rules, M.pendingRequest, { reasons: ['ITEMS_COVERED_BY_PENDING_REQUEST'] })
      : action('INELIGIBLE', rules, M.nothingLeft, { reasons: ['NOTHING_LEFT'] });
    if (!receipt) return action('REQUIRES_MANUAL_REVIEW', rules, M.missingReceipt, { reasons: ['MISSING_RECEIPT_TIMESTAMP'] });
    return null;
  };

  // ---- 1.1 / 1.2 change-of-mind return -----------------------------------------------------------------------------
  let returnForRefund = precondition(['1.1', '1.2'], true);
  if (!returnForRefund && receipt) {
    const candidates = CHANGE_OF_MIND_CANDIDATE_DAYS.map((days) => new Date(receipt.getTime() + days * DAY));
    const resolved = policy.changeOfMind.windowDays;
    const reasons: string[] = [];
    if (policy.changeOfMind.personalCareExclusion === 'ENFORCE') {
      returnForRefund = action('INELIGIBLE', ['1.2'], M.personalCare, { reasons: ['PERSONAL_CARE_EXCLUSION'] });
    } else if (resolved === null) {
      reasons.push('RETURN_WINDOW_CONFLICT_2_VS_3_DAYS');
      if (policy.changeOfMind.personalCareExclusion === 'REVIEW') reasons.push('PERSONAL_CARE_EXCLUSION_TO_CONFIRM');
      if (now.getTime() > candidates[candidates.length - 1]!.getTime()) reasons.push('OUTSIDE_ALL_DRAFT_WINDOWS');
      returnForRefund = action('REQUIRES_MANUAL_REVIEW', ['1.1', '1.2', '1.5'], M.returnReview, {
        reasons, candidateDeadlines: candidates.map((d) => d.toISOString()) });
    } else {
      const deadline = new Date(receipt.getTime() + resolved * DAY);
      const expired = now.getTime() > deadline.getTime();
      if (expired && policy.changeOfMind.enforcement === 'ENFORCE') {
        returnForRefund = action('INELIGIBLE', ['1.1', '1.2'], M.returnExpired, { reasons: ['RETURN_WINDOW_EXPIRED'], deadline: iso(deadline), remainingSeconds: 0 });
      } else if (expired || policy.changeOfMind.personalCareExclusion === 'REVIEW') {
        returnForRefund = action('REQUIRES_MANUAL_REVIEW', ['1.1', '1.2', '1.5'], M.returnReview, {
          reasons: [...(expired ? ['OUTSIDE_RETURN_WINDOW'] : []), ...(policy.changeOfMind.personalCareExclusion === 'REVIEW' ? ['PERSONAL_CARE_EXCLUSION_TO_CONFIRM'] : [])],
          deadline: iso(deadline), remainingSeconds: remaining(deadline, now) });
      } else {
        returnForRefund = action('ELIGIBLE', ['1.1', '1.5'], null, { deadline: iso(deadline), remainingSeconds: remaining(deadline, now) });
      }
    }
  }

  // ---- 1.3 defective / damaged / non-conforming ---------------------------------------------------------------------
  let defectReport = precondition(['1.3'], false);
  if (!defectReport && receipt) {
    const requested = new Date(receipt.getTime() + policy.defect.reportWithinHours * 3_600_000);
    defectReport = now.getTime() <= requested.getTime()
      ? action('ELIGIBLE', ['1.3', '1.5'], M.defectAllowed, { requiresEvidence: policy.defect.evidenceRequired, deadline: iso(requested), remainingSeconds: remaining(requested, now) })
      // A late report is never rejected: the [24] h is a request "without prejudice to statutory rights".
      : action('REQUIRES_MANUAL_REVIEW', ['1.3'], M.defectLate, { requiresEvidence: policy.defect.evidenceRequired, reasons: ['LATE_DEFECT_REPORT'], deadline: iso(requested), remainingSeconds: 0 });
  }

  // ---- 1.7 exchange ---------------------------------------------------------------------------------------------------
  let exchange = precondition(['1.7'], false);
  if (!exchange && receipt) {
    const deadline = new Date(receipt.getTime() + policy.exchange.windowDays * DAY);
    const expired = now.getTime() > deadline.getTime();
    if (expired && policy.exchange.enforcement === 'ENFORCE') {
      exchange = action('INELIGIBLE', ['1.7'], M.exchangeExpired, { reasons: ['EXCHANGE_WINDOW_EXPIRED'], deadline: iso(deadline), remainingSeconds: 0 });
    } else {
      // "with the conditions above" imports the unresolved 1.2 points for a change-of-mind exchange; a defect exchange is 1.3.
      exchange = action(expired ? 'REQUIRES_MANUAL_REVIEW' : 'ELIGIBLE', ['1.7', '1.3'], expired ? M.returnReview : null, {
        reasons: expired ? ['OUTSIDE_EXCHANGE_WINDOW'] : [], deadline: iso(deadline), remainingSeconds: remaining(deadline, now) });
    }
  }

  const confirmReceipt = order.canConfirmReceipt
    ? action('ELIGIBLE', ['24H_COMPLETION'], M.confirmReceipt, { channel: 'APP' })
    : action('INELIGIBLE', ['24H_COMPLETION'], null, { reasons: [order.finalizedAt ? 'ALREADY_COMPLETED' : 'NOT_AVAILABLE'] });

  const correctionDeadline = new Date(order.placedAt.getTime() + policy.dataCorrectionHours * 3_600_000);
  const dataCorrection = CANCELLABLE.includes(order.status) && !order.handedOverAt && now.getTime() <= correctionDeadline.getTime()
    ? action('REQUIRES_MANUAL_REVIEW', ['3.4'], M.correction, { channel: 'CUSTOMER_SERVICE', deadline: iso(correctionDeadline), remainingSeconds: remaining(correctionDeadline, now) })
    : action('INELIGIBLE', ['3.4'], M.correctionClosed, { reasons: ['CORRECTION_PERIOD_CLOSED'] });

  return {
    orderId: order.id,
    policyVersion: policy.version,
    policyStatus: policy.approvalStatus,
    evaluatedAt: now.toISOString(),
    receipt: { receivedAt: iso(receipt), source: order.receivedAtSource },
    actions: { cancel, delayCancellation, returnForRefund: returnForRefund!, defectReport: defectReport!, exchange: exchange!, confirmReceipt, dataCorrection },
    items,
    reasonCodes: (Object.keys(REASON_CODE_LABELS) as ReturnReasonCode[]).map((code) => ({
      code, label: REASON_CODE_LABELS[code], requiresEvidence: DEFECT_REASONS.has(code) && policy.defect.evidenceRequired,
      kind: DEFECT_REASONS.has(code) ? 'DEFECT' : 'CHANGE_OF_MIND',
    })),
    currency: order.currency,
    paidAmount: paidCents / 100,
    estimatedRefundableAmount: refundableCents / 100,
    refundSlaDays: policy.refundSlaDays,
  };
}

/** The action that governs a submitted request (type + reason). */
export function governingAction(eligibility: OrderEligibility, type: 'REFUND' | 'EXCHANGE' | 'CANCELLATION', reasonCode: string | null | undefined): { key: keyof OrderEligibility['actions']; action: ActionEligibility } {
  if (type === 'CANCELLATION') return { key: 'delayCancellation', action: eligibility.actions.delayCancellation };
  if (reasonCode && DEFECT_REASONS.has(reasonCode)) return { key: 'defectReport', action: eligibility.actions.defectReport };
  if (type === 'EXCHANGE') return { key: 'exchange', action: eligibility.actions.exchange };
  return { key: 'returnForRefund', action: eligibility.actions.returnForRefund };
}

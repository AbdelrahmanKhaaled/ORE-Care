/**
 * Logestechs raw status -> ORE CARE semantic shipment status and order effect.
 *
 * Source of the raw keys: the read-only GET /secure/integration/packages/statuses list observed on the provider (the Postman
 * collection documents the endpoint but no values and no semantics). The SEMANTICS below are therefore an interpretation of the
 * key names and are marked `verified: false` until Logestechs confirms them in writing (docs/order-lifecycle/
 * LOGESTECHS_STATUS_MAPPING.md, "Questions for Logestechs"). Conservative rules:
 *  - only DELIVERED_TO_RECIPIENT can deliver an order; nothing else (COMPLETED included) is ever read as a delivery;
 *  - returned, refused, cancelled and closed-without-delivery statuses are exceptions for an administrator, never success;
 *  - an unknown key is stored raw, changes nothing and raises no customer notification.
 * Persisted separately: `shipments.provider_status` (raw) and `shipments.normalized_status` (this mapping).
 */

export const ShipmentSemanticStatus = {
  CREATED: 'CREATED',
  AWAITING_PICKUP: 'AWAITING_PICKUP',
  COLLECTED_BY_CARRIER: 'COLLECTED_BY_CARRIER',
  IN_TRANSIT: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  FAILED_ATTEMPT: 'FAILED_ATTEMPT',
  REFUSED: 'REFUSED',
  CANCELLED: 'CANCELLED',
  RETURNING_TO_SENDER: 'RETURNING_TO_SENDER',
  RETURNED_TO_SENDER: 'RETURNED_TO_SENDER',
  LOST: 'LOST',
  DAMAGED: 'DAMAGED',
  CLOSED: 'CLOSED',
  OTHER: 'OTHER',
  UNKNOWN: 'UNKNOWN',
} as const;
export type ShipmentSemanticStatus = (typeof ShipmentSemanticStatus)[keyof typeof ShipmentSemanticStatus];

/** What a carrier status does to the order. Order transitions remain forward-only and are re-checked by the order domain. */
export type OrderEffect =
  /** Nothing to do on the order (informational). */
  | 'NONE'
  /** First carrier possession: the goods left the store (PREPARING -> OUT_FOR_DELIVERY; cancellation no longer direct). */
  | 'HANDOVER'
  /** Verified delivery: -> DELIVERED and the 24-hour completion window starts. */
  | 'DELIVERED'
  /** Customer-visible delay information without a status change. */
  | 'DELIVERY_POSTPONED'
  /** Needs an administrator: never completes, never cancels the order automatically. */
  | 'EXCEPTION';

export interface StatusMapping {
  normalized: ShipmentSemanticStatus;
  effect: OrderEffect;
  /** Statuses after which the package will not change any more (polling stops). */
  final: boolean;
  /** true only once the provider confirmed the meaning in writing. */
  verified: boolean;
  description: string;
}

export const LOGESTECHS_STATUS_MAP: Readonly<Record<string, StatusMapping>> = {
  APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER: {
    normalized: ShipmentSemanticStatus.AWAITING_PICKUP, effect: 'NONE', final: false, verified: false,
    description: 'Package registered and approved; waiting for a dispatcher / driver. Still cancellable through the API.',
  },
  SCANNED_BY_DRIVER_AND_IN_CAR: {
    normalized: ShipmentSemanticStatus.COLLECTED_BY_CARRIER, effect: 'HANDOVER', final: false, verified: false,
    description: 'A driver scanned the package into the vehicle: first physical carrier possession (handover).',
  },
  SCANNED_BY_HANDLER_AND_UNLOADED: {
    normalized: ShipmentSemanticStatus.IN_TRANSIT, effect: 'HANDOVER', final: false, verified: false,
    description: 'Unloaded and scanned at a carrier hub: in transit (implies carrier possession).',
  },
  POSTPONED_DELIVERY: {
    normalized: ShipmentSemanticStatus.FAILED_ATTEMPT, effect: 'DELIVERY_POSTPONED', final: false, verified: false,
    description: 'Delivery attempt postponed / not completed; the package stays with the carrier.',
  },
  DELIVERED_TO_RECIPIENT: {
    normalized: ShipmentSemanticStatus.DELIVERED, effect: 'DELIVERED', final: false, verified: false,
    description: 'Delivered to the customer. The only status that delivers an order and starts the 24-hour completion window.',
  },
  RETURNED_BY_RECIPIENT: {
    normalized: ShipmentSemanticStatus.REFUSED, effect: 'EXCEPTION', final: true, verified: false,
    description: 'Refused / returned by the recipient at delivery. Never a delivery; an administrator decides the next step.',
  },
  DELIVERED_TO_SENDER: {
    normalized: ShipmentSemanticStatus.RETURNED_TO_SENDER, effect: 'EXCEPTION', final: true, verified: false,
    description: 'Returned to ORE CARE (the sender). Never a delivery.',
  },
  CANCELLED: {
    normalized: ShipmentSemanticStatus.CANCELLED, effect: 'EXCEPTION', final: true, verified: false,
    description: 'Cancelled at the carrier. The order is NOT cancelled automatically (stock, payment and ERP need a decision).',
  },
  COMPLETED: {
    normalized: ShipmentSemanticStatus.CLOSED, effect: 'NONE', final: true, verified: false,
    description: 'Closed at the carrier (meaning undocumented: possibly delivered and settled). Never read as a delivery; '
      + 'an exception when the order was not delivered.',
  },
  SWAPPED: {
    normalized: ShipmentSemanticStatus.OTHER, effect: 'EXCEPTION', final: false, verified: false,
    description: 'Exchange (swap) shipment status; meaning for a normal order undocumented.',
  },
  BROUGHT: {
    normalized: ShipmentSemanticStatus.OTHER, effect: 'EXCEPTION', final: false, verified: false,
    description: 'Meaning undocumented.',
  },
};

/** Semantic categories the task names that have NO observed Logestechs key (cannot be mapped until the provider documents one). */
export const UNMAPPED_SEMANTIC_CATEGORIES: ShipmentSemanticStatus[] = [
  ShipmentSemanticStatus.OUT_FOR_DELIVERY, ShipmentSemanticStatus.RETURNING_TO_SENDER, ShipmentSemanticStatus.LOST,
  ShipmentSemanticStatus.DAMAGED,
];

export function mapLogestechsStatus(raw: string | null | undefined): StatusMapping {
  if (raw && Object.prototype.hasOwnProperty.call(LOGESTECHS_STATUS_MAP, raw)) return LOGESTECHS_STATUS_MAP[raw]!;
  return { normalized: ShipmentSemanticStatus.UNKNOWN, effect: 'NONE', final: false, verified: false, description: 'Unknown provider status' };
}

/** Raw statuses after which polling stops. */
export const FINAL_PROVIDER_STATUSES: string[] = Object.entries(LOGESTECHS_STATUS_MAP).filter(([, m]) => m.final).map(([key]) => key);

// ------------------------------------------------------------------------------------------------------------------
// expectedDeliveryDate
// ------------------------------------------------------------------------------------------------------------------

export interface ExpectedDelivery {
  /** Exactly as received (string form). */
  raw: string;
  /** DATE: a calendar date (stored as its UTC midnight). DATETIME: an absolute instant. null: kept raw, not interpreted. */
  kind: 'DATE' | 'DATETIME' | null;
  at: Date | null;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/;
const DATETIME_NO_ZONE = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?$/;

function validDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/**
 * Reads the top-level `expectedDeliveryDate` of a Logestechs answer. The field name comes from the business requirement; it is
 * NOT in the supplied collection, so its presence and format must be verified on the provider test server. Rules:
 *  - "YYYY-MM-DD"                       -> DATE (an absolute calendar date, never a number of days);
 *  - ISO date-time with Z or an offset  -> DATETIME (absolute instant);
 *  - ISO date-time without a zone       -> DATE of its date part (the zone is unknown, the calendar date is not);
 *  - numbers / durations / anything else -> stored raw, NOT interpreted (their semantics are undocumented), so no estimate
 *    is invented. Missing -> null.
 */
export function extractExpectedDelivery(raw: unknown): ExpectedDelivery | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const value = (raw as Record<string, unknown>).expectedDeliveryDate;
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return { raw: String(value), kind: null, at: null };
  if (typeof value !== 'string') return null;
  const text = value.trim().slice(0, 100);
  const dateOnly = DATE_ONLY.exec(text);
  if (dateOnly) {
    const date = validDate(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
    return { raw: text, kind: date ? 'DATE' : null, at: date };
  }
  if (DATETIME_WITH_ZONE.test(text)) {
    const at = new Date(text);
    return Number.isNaN(at.getTime()) ? { raw: text, kind: null, at: null } : { raw: text, kind: 'DATETIME', at };
  }
  const local = DATETIME_NO_ZONE.exec(text);
  if (local) {
    const [year, month, day] = local[1]!.split('-').map(Number) as [number, number, number];
    const date = validDate(year, month, day);
    return { raw: text, kind: date ? 'DATE' : null, at: date };
  }
  return { raw: text, kind: null, at: null };
}

/** The store's calendar (Saudi Arabia, UTC+3, no DST). */
export const STORE_TIME_ZONE = 'Asia/Riyadh';

/** Calendar date (YYYY-MM-DD) the customer should be told, or null when nothing reliable is known. */
export function expectedDeliveryDateOf(kind: string | null | undefined, at: Date | null | undefined): string | null {
  if (!at || !kind) return null;
  if (kind === 'DATE') return at.toISOString().slice(0, 10);
  if (kind === 'DATETIME') {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: STORE_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    return parts; // en-CA renders YYYY-MM-DD
  }
  return null;
}

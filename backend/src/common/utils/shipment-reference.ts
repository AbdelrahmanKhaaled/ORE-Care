/**
 * Shipment reference entered by the admin before confirming a delivery order: exactly four ASCII letters followed by
 * exactly four digits (e.g. ABCD1234). No separators, spaces or other characters. Letters are stored upper-case.
 */
export const SHIPMENT_REFERENCE_PATTERN = /^[A-Za-z]{4}[0-9]{4}$/;

export const SHIPMENT_REFERENCE_MESSAGE = 'Shipment reference must be exactly 4 letters followed by 4 digits (e.g. ABCD1234)';

export function isValidShipmentReference(value: unknown): value is string {
  return typeof value === 'string' && SHIPMENT_REFERENCE_PATTERN.test(value);
}

/** Returns the canonical (upper-case) reference, or null when the value is not a valid reference. */
export function normalizeShipmentReference(value: unknown): string | null {
  return isValidShipmentReference(value) ? value.toUpperCase() : null;
}

import { v7 as uuidv7, validate as uuidValidate, version as uuidVersion } from 'uuid';

/**
 * Generates an RFC 9562 compliant UUID v7 identifier.
 * UUID v7 encodes a Unix millisecond timestamp in the leading 48 bits,
 * ensuring chronological sortability and optimal MySQL B-Tree indexing.
 */
export function generateUuidV7(): string {
  return uuidv7();
}

/**
 * Validates whether a given string is a valid UUID.
 */
export function isValidUuid(id: string): boolean {
  return uuidValidate(id);
}

/**
 * Validates whether a given string is specifically a UUID v7.
 */
export function isUuidV7(id: string): boolean {
  return uuidValidate(id) && uuidVersion(id) === 7;
}

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { AppError } from '../errors/AppError.js';

/**
 * Application-level encryption of refund payout destinations (IBAN / e-wallet id) at rest.
 *
 * AES-256-GCM (authenticated). Stored format: `enc:v1:<keyId>:<iv>:<tag>:<ciphertext>` (base64url). The additional
 * authenticated data binds a value to the row it belongs to (`payout:<table>:<row id>`), so a ciphertext copied to another
 * row, or any modified byte, fails authentication instead of decrypting.
 *
 * Keys come ONLY from the environment (never the database or source control):
 *   PAYOUT_ENCRYPTION_KEYS="k2:<base64 32 bytes>,k1:<base64 32 bytes>"
 * The FIRST entry encrypts new values; every entry can decrypt (rotation: prepend a new key, re-encrypt, then drop the old one).
 * Values without the `enc:v1:` prefix are legacy plaintext: they are returned unchanged by `decrypt` until migrated.
 */
const PREFIX = 'enc:v1:';
const KEY_ID = /^[a-z0-9_-]{1,16}$/;

export interface PayoutKey { id: string; key: Buffer }

export class PayoutCipher {
  constructor(private readonly keys: readonly PayoutKey[]) {
    if (keys.length === 0) throw new Error('PayoutCipher needs at least one key');
    for (const { id, key } of keys) {
      if (!KEY_ID.test(id)) throw new Error('Payout key ids must match [a-z0-9_-]{1,16}');
      if (key.length !== 32) throw new Error(`Payout key "${id}" must be 32 bytes (base64 of 32 random bytes)`);
    }
  }

  get activeKeyId(): string { return this.keys[0]!.id; }

  static isEncrypted(value: string | null | undefined): boolean { return typeof value === 'string' && value.startsWith(PREFIX); }

  /** Key id a stored value was encrypted with, or null for legacy plaintext. */
  static keyIdOf(value: string): string | null { return PayoutCipher.isEncrypted(value) ? (value.split(':')[2] ?? null) : null; }

  encrypt(plain: string, aad: string): string {
    const { id, key } = this.keys[0]!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return `${PREFIX}${id}:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${ct.toString('base64url')}`;
  }

  /** Plaintext of a stored value. Legacy plaintext passes through. Throws a generic error (no detail, no value) on tampering or a wrong key/row. */
  decrypt(stored: string, aad: string): string {
    if (!PayoutCipher.isEncrypted(stored)) return stored;
    const [, , keyId, iv, tag, ct] = stored.split(':');
    const key = this.keys.find((k) => k.id === keyId)?.key;
    try {
      if (!key || !iv || !tag || !ct) throw new Error('malformed');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
    } catch {
      throw AppError.internal('The stored payout destination could not be decrypted', { reason: 'PAYOUT_DECRYPTION_FAILED' });
    }
  }
}

export const payoutAad = (table: 'refunds' | 'refund_requests', id: string): string => `payout:${table}:${id}`;

/** Parses PAYOUT_ENCRYPTION_KEYS; null when it is not configured (callers fail closed). Throws on a malformed value. */
export function payoutCipherFromEnv(source: NodeJS.ProcessEnv = process.env): PayoutCipher | null {
  const raw = source.PAYOUT_ENCRYPTION_KEYS?.trim();
  if (!raw) return null;
  const keys = raw.split(',').map((entry) => {
    const separator = entry.indexOf(':');
    return { id: entry.slice(0, separator).trim(), key: Buffer.from(entry.slice(separator + 1).trim(), 'base64') };
  });
  return new PayoutCipher(keys);
}

/** 503 used when a payout destination would have to be stored or read without a configured key: never stores plaintext. */
export function payoutEncryptionUnavailable(): AppError {
  return AppError.serviceUnavailable('Payout details cannot be stored securely right now', { reason: 'PAYOUT_ENCRYPTION_NOT_CONFIGURED' });
}

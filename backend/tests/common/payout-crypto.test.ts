import { describe, expect, it } from 'vitest';

import { PayoutCipher, payoutAad, payoutCipherFromEnv } from '@/common/utils/payout-crypto.js';

const key = (n: number) => Buffer.alloc(32, n);
const IBAN = 'SA0380000000608010167519';
const aad = payoutAad('refund_requests', 'row-1');

describe('payout destination encryption (AES-256-GCM)', () => {
  const k1 = new PayoutCipher([{ id: 'k1', key: key(1) }]);

  it('round-trips, never stores the plaintext, and uses a fresh IV every time', () => {
    const a = k1.encrypt(IBAN, aad); const b = k1.encrypt(IBAN, aad);
    expect(a).toMatch(/^enc:v1:k1:[\w-]+:[\w-]+:[\w-]+$/);
    expect(a).not.toContain(IBAN);
    expect(a).not.toBe(b);
    expect(k1.decrypt(a, aad)).toBe(IBAN);
    expect(a.length).toBeLessThanOrEqual(255); // fits the VARCHAR(255) column
  });

  it('detects tampering of every part, a ciphertext moved to another row and a wrong key — with a generic error that leaks nothing', () => {
    const stored = k1.encrypt(IBAN, aad);
    const [p0, p1, keyId, iv, tag, ct] = stored.split(':') as [string, string, string, string, string, string];
    const flip = (s: string) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
    for (const bad of [`${p0}:${p1}:${keyId}:${flip(iv)}:${tag}:${ct}`, `${p0}:${p1}:${keyId}:${iv}:${flip(tag)}:${ct}`, `${p0}:${p1}:${keyId}:${iv}:${tag}:${flip(ct)}`, `${p0}:${p1}:${keyId}:${iv}:${tag}`]) {
      expect(() => k1.decrypt(bad, aad)).toThrowError(/could not be decrypted/);
    }
    expect(() => k1.decrypt(stored, payoutAad('refund_requests', 'row-2'))).toThrowError(/could not be decrypted/); // copied to another row
    expect(() => k1.decrypt(stored, payoutAad('refunds', 'row-1'))).toThrowError(/could not be decrypted/); // other table
    expect(() => new PayoutCipher([{ id: 'k1', key: key(2) }]).decrypt(stored, aad)).toThrowError(/could not be decrypted/);
    try { k1.decrypt(`${p0}:${p1}:${keyId}:${iv}:${tag}:${flip(ct)}`, aad); } catch (e) { expect(JSON.stringify(e)).not.toContain(IBAN); expect((e as { details: { reason: string } }).details.reason).toBe('PAYOUT_DECRYPTION_FAILED'); }
  });

  it('legacy plaintext passes through decrypt unchanged (until migrated) and is recognised', () => {
    expect(PayoutCipher.isEncrypted(IBAN)).toBe(false);
    expect(k1.decrypt(IBAN, aad)).toBe(IBAN);
    expect(PayoutCipher.keyIdOf(IBAN)).toBeNull();
  });

  it('rotates: the first key encrypts, every configured key decrypts, a removed key cannot', () => {
    const old = k1.encrypt(IBAN, aad);
    const rotated = new PayoutCipher([{ id: 'k2', key: key(2) }, { id: 'k1', key: key(1) }]);
    expect(rotated.activeKeyId).toBe('k2');
    expect(rotated.decrypt(old, aad)).toBe(IBAN);
    const fresh = rotated.encrypt(IBAN, aad);
    expect(PayoutCipher.keyIdOf(fresh)).toBe('k2');
    expect(() => new PayoutCipher([{ id: 'k3', key: key(3) }]).decrypt(old, aad)).toThrowError(/could not be decrypted/);
  });

  it('parses PAYOUT_ENCRYPTION_KEYS and rejects malformed keys; unset means not configured', () => {
    expect(payoutCipherFromEnv({})).toBeNull();
    const c = payoutCipherFromEnv({ PAYOUT_ENCRYPTION_KEYS: `k2:${key(2).toString('base64')}, k1:${key(1).toString('base64')}` });
    expect(c?.activeKeyId).toBe('k2');
    expect(() => payoutCipherFromEnv({ PAYOUT_ENCRYPTION_KEYS: 'k1:c2hvcnQ=' })).toThrow(/32 bytes/);
    expect(() => payoutCipherFromEnv({ PAYOUT_ENCRYPTION_KEYS: `BAD KEY:${key(1).toString('base64')}` })).toThrow(/key ids/);
  });
});

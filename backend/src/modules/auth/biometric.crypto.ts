import crypto from 'node:crypto';

/**
 * Cryptographic contract of biometric sign-in (documented for the apps in docs/api/auth.md).
 *
 * - Algorithm `ES256`: ECDSA on NIST P-256 (secp256r1 / prime256v1) with SHA-256. The only curve the iOS Secure
 *   Enclave supports, and supported by Android Keystore (TEE/StrongBox).
 * - Public key: base64 of either the DER SubjectPublicKeyInfo (91 bytes; Android `PublicKey.getEncoded()`) or the raw
 *   uncompressed point `04 || X || Y` (65 bytes; iOS `SecKeyCopyExternalRepresentation`). Stored as SPKI.
 * - Challenge: 32 random bytes, base64url without padding (43 ASCII characters).
 * - Signed message: the UTF-8 bytes of `ore-care-biometric-login:v1:<challengeId>:<challenge>` (all ASCII).
 * - Signature: base64 of the DER (ASN.1 / X9.62) ECDSA signature over the message with SHA-256, which is what iOS
 *   `.ecdsaSignatureMessageX962SHA256` and Android `SHA256withECDSA` produce.
 *
 * Base64 inputs may use the standard or the URL-safe alphabet, with or without padding.
 */
export const BIOMETRIC_ALGORITHMS = ['ES256'] as const;
export type BiometricAlgorithm = (typeof BIOMETRIC_ALGORITHMS)[number];

export const BIOMETRIC_SIGNING_CONTEXT = 'ore-care-biometric-login:v1';

const CHALLENGE_BYTES = 32;
const P256_RAW_POINT_LENGTH = 65;
const P256_COORDINATE_LENGTH = 32;
const BASE64_PATTERN = /^[A-Za-z0-9+/_-]+={0,2}$/;

/** A fresh, cryptographically random challenge (base64url, no padding). */
export function generateBiometricChallenge(): string {
  return crypto.randomBytes(CHALLENGE_BYTES).toString('base64url');
}

/** The exact text whose UTF-8 bytes the device signs; rebuilt on the server from stored values only. */
export function buildBiometricSignedMessage(challengeId: string, challenge: string): string {
  return `${BIOMETRIC_SIGNING_CONTEXT}:${challengeId}:${challenge}`;
}

/** Decodes standard or URL-safe base64 (padding optional); null when the text is not base64. */
export function decodeBase64(value: string): Buffer | null {
  if (!BASE64_PATTERN.test(value)) return null;
  const unpadded = value.replace(/=+$/, '');
  if (unpadded.length % 4 === 1) return null;
  return Buffer.from(unpadded, 'base64');
}

/**
 * Parses an ES256 public key (SPKI DER or raw uncompressed point, base64) and returns it as canonical SPKI DER base64.
 * Null for anything else: another curve or key type, a point not on the curve, a private key, or malformed input.
 */
export function normalizeEs256PublicKey(encoded: string): string | null {
  const bytes = decodeBase64(encoded);
  if (!bytes) return null;

  let key: crypto.KeyObject;
  try {
    if (bytes.length === P256_RAW_POINT_LENGTH && bytes[0] === 0x04) {
      key = crypto.createPublicKey({
        key: {
          kty: 'EC',
          crv: 'P-256',
          x: bytes.subarray(1, 1 + P256_COORDINATE_LENGTH).toString('base64url'),
          y: bytes.subarray(1 + P256_COORDINATE_LENGTH).toString('base64url'),
        },
        format: 'jwk',
      });
    } else {
      key = crypto.createPublicKey({ key: bytes, format: 'der', type: 'spki' });
    }
  } catch {
    return null;
  }

  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return null;
  return key.export({ format: 'der', type: 'spki' }).toString('base64');
}

/** True only when `signature` (DER, base64) is a valid ES256 signature of `message` by the stored SPKI public key. */
export function verifyEs256Signature(publicKeySpki: string, message: string, signature: string): boolean {
  const signatureBytes = decodeBase64(signature);
  if (!signatureBytes) return false;
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKeySpki, 'base64'), format: 'der', type: 'spki' });
    return crypto.verify('sha256', Buffer.from(message, 'utf8'), { key, dsaEncoding: 'der' }, signatureBytes);
  } catch {
    return false;
  }
}

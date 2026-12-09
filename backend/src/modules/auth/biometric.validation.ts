import { z } from 'zod';

import { BIOMETRIC_ALGORITHMS, decodeBase64, normalizeEs256PublicKey } from './biometric.crypto.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_SIGNATURE_BYTES = 80; // DER ECDSA P-256 signatures are 70-72 bytes

/** App-generated installation UUID (any version; v4 recommended), compared lowercase. */
const deviceIdField = z
  .string({ message: 'deviceId is required' })
  .trim()
  .toLowerCase()
  .regex(UUID_PATTERN, 'deviceId must be a UUID (e.g. 3f2b8c1e-9d4a-4f6b-8e2a-1c5d7e9f0a3b)');

/**
 * Bodies are strict: an unknown field is refused (422) rather than dropped, so no biometric data (images, templates),
 * private key or user id can be sent, even by mistake.
 */
export const biometricRegisterSchema = z.strictObject({
  deviceId: deviceIdField,
  publicKey: z
    .string({ message: 'publicKey is required' })
    .trim()
    .max(1024, 'publicKey is too long')
    .transform((value, ctx) => {
      const spki = normalizeEs256PublicKey(value);
      if (!spki) {
        ctx.addIssue({
          code: 'custom',
          message:
            'publicKey must be a base64 ECDSA P-256 public key: DER SubjectPublicKeyInfo or the 65-byte uncompressed point',
        });
        return z.NEVER;
      }
      return spki;
    }),
  algorithm: z
    .string({ message: 'algorithm is required' })
    .trim()
    .toUpperCase()
    .pipe(z.enum(BIOMETRIC_ALGORITHMS, { message: `algorithm must be one of: ${BIOMETRIC_ALGORITHMS.join(', ')}` })),
});

export const biometricChallengeSchema = z.strictObject({
  deviceId: deviceIdField,
});

export const biometricVerifySchema = z.strictObject({
  deviceId: deviceIdField,
  challengeId: z
    .string({ message: 'challengeId is required' })
    .trim()
    .toLowerCase()
    .regex(UUID_PATTERN, 'challengeId must be the id returned by POST /auth/biometric/challenge'),
  signature: z
    .string({ message: 'signature is required' })
    .trim()
    .refine((value) => {
      const bytes = decodeBase64(value);
      return bytes !== null && bytes.length > 0 && bytes.length <= MAX_SIGNATURE_BYTES;
    }, 'signature must be the base64 DER-encoded ECDSA signature'),
});

export const biometricDeviceParamsSchema = z.object({
  deviceId: deviceIdField,
});

export type BiometricRegisterBody = z.infer<typeof biometricRegisterSchema>;
export type BiometricChallengeBody = z.infer<typeof biometricChallengeSchema>;
export type BiometricVerifyBody = z.infer<typeof biometricVerifySchema>;
export type BiometricDeviceParams = z.infer<typeof biometricDeviceParamsSchema>;

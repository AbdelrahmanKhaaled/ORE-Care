import { type RequestHandler, Router } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import type { BiometricController } from './biometric.controller.js';
import {
  biometricChallengeSchema,
  biometricDeviceParamsSchema,
  biometricRegisterSchema,
  biometricVerifySchema,
} from './biometric.validation.js';

/** Mounted at /auth/biometric. Full contract for the apps: docs/api/auth.md, "Biometric sign-in". */
export function createBiometricRoutes(controller: BiometricController, authMiddleware: RequestHandler): Router {
  const router = Router();

  /**
   * @openapi
   * /auth/biometric/register:
   *   post:
   *     summary: Enable biometric sign-in on this device (store the device public key)
   *     description: >
   *       Call after a normal sign-in. The app creates an ECDSA P-256 key pair in the Secure Enclave / Android
   *       Keystore that requires biometric authentication, keeps the private key on the device and sends only the
   *       public key. No biometric data is ever sent. The credential belongs to the signed-in customer (no user id is
   *       accepted). Re-registering the same device replaces its key. Unknown fields are refused.
   *     tags: [Auth]
   *     security:
   *       - bearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             additionalProperties: false
   *             required: [deviceId, publicKey, algorithm]
   *             properties:
   *               deviceId:
   *                 type: string
   *                 format: uuid
   *                 description: App-generated UUID kept in secure storage for this installation (compared lowercase).
   *               publicKey:
   *                 type: string
   *                 description: >
   *                   Base64 P-256 public key: DER SubjectPublicKeyInfo (91 bytes, Android getEncoded()) or the raw
   *                   uncompressed point 04||X||Y (65 bytes, iOS SecKeyCopyExternalRepresentation).
   *               algorithm:
   *                 type: string
   *                 enum: [ES256]
   *     responses:
   *       201:
   *         description: "Registered: { deviceId, algorithm, createdAt, updatedAt, lastUsedAt }"
   *       200:
   *         description: Already registered by this customer; key updated or unchanged (same body)
   *       401:
   *         description: Missing or invalid access token
   *       403:
   *         description: Not a customer account, or account suspended
   *       409:
   *         description: The device is set up for biometric sign-in on another account
   *       422:
   *         description: Invalid deviceId, public key or algorithm, or an unknown field
   */
  router.post('/register', authMiddleware, validate({ body: biometricRegisterSchema }), controller.register);

  /**
   * @openapi
   * /auth/biometric/challenge:
   *   post:
   *     summary: Start a biometric sign-in (one-time challenge for this device)
   *     description: >
   *       No access token needed. Returns a single-use challenge valid for 120 seconds; a new request replaces any
   *       earlier challenge of the device. Never returns tokens or account details.
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             additionalProperties: false
   *             required: [deviceId]
   *             properties:
   *               deviceId:
   *                 type: string
   *                 format: uuid
   *     responses:
   *       200:
   *         description: "{ challengeId, challenge, signedMessage, algorithm, expiresAt, expiresInSeconds }: sign the UTF-8 bytes of signedMessage"
   *       401:
   *         description: Biometric sign-in is not set up on this device (unknown or revoked)
   *       422:
   *         description: Invalid deviceId
   *       429:
   *         description: Too many requests
   */
  router.post('/challenge', validate({ body: biometricChallengeSchema }), controller.challenge);

  /**
   * @openapi
   * /auth/biometric/verify:
   *   post:
   *     summary: Complete a biometric sign-in with the device signature
   *     description: >
   *       Verifies the ES256 signature of the challenge's signedMessage with the device's registered key and signs the
   *       customer in: same response as POST /auth/login, with a new access token and refresh token (the refresh token
   *       rotates through POST /auth/refresh like any other). Each challenge allows one attempt.
   *     tags: [Auth]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             additionalProperties: false
   *             required: [deviceId, challengeId, signature]
   *             properties:
   *               deviceId:
   *                 type: string
   *                 format: uuid
   *               challengeId:
   *                 type: string
   *                 format: uuid
   *               signature:
   *                 type: string
   *                 description: Base64 DER ECDSA signature (SHA-256) of the UTF-8 bytes of signedMessage
   *     responses:
   *       200:
   *         description: "Signed in: { user, tokens: { accessToken, refreshToken } }"
   *       401:
   *         description: Device not set up or revoked, challenge invalid/expired/used, or signature invalid
   *       403:
   *         description: Account is suspended
   *       422:
   *         description: Invalid body
   *       429:
   *         description: Too many failed attempts
   */
  router.post('/verify', validate({ body: biometricVerifySchema }), controller.verify);

  /**
   * @openapi
   * /auth/biometric/{deviceId}:
   *   delete:
   *     summary: Disable biometric sign-in for one of your devices
   *     description: >
   *       Revokes the device credential; pending challenges stop working at once. Sessions are not signed out (use
   *       POST /auth/logout for that) and other devices keep biometric sign-in. Repeating it is harmless.
   *     tags: [Auth]
   *     security:
   *       - bearerAuth: []
   *     parameters:
   *       - in: path
   *         name: deviceId
   *         required: true
   *         schema:
   *           type: string
   *           format: uuid
   *     responses:
   *       200:
   *         description: "{ deviceId, revoked: true }"
   *       401:
   *         description: Missing or invalid access token
   *       404:
   *         description: No biometric sign-in for this device on your account
   *       422:
   *         description: Invalid deviceId
   */
  router.delete('/:deviceId', authMiddleware, validate({ params: biometricDeviceParamsSchema }), controller.revoke);

  return router;
}

import { AppError } from '../../common/errors/AppError.js';
import type { AuthenticatedUser } from '../../common/types/auth.types.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { BiometricCredential } from '../../generated/prisma/client.js';
import { BiometricRateLimiter } from './auth.rate-limit.js';
import type { AuthService } from './auth.service.js';
import type { AuthResponseData, RequestMetadata } from './auth.types.js';
import {
  buildBiometricSignedMessage,
  generateBiometricChallenge,
  verifyEs256Signature,
} from './biometric.crypto.js';
import type { BiometricRepository } from './biometric.repository.js';
import type {
  BiometricChallengeBody,
  BiometricRegisterBody,
  BiometricVerifyBody,
} from './biometric.validation.js';

export const BIOMETRIC_CHALLENGE_TTL_MS = 2 * 60 * 1000; // 2 minutes

export const BIOMETRIC_MESSAGES = {
  customersOnly: 'Biometric sign-in is only available for customer accounts.',
  deviceTaken: 'This device is already set up for biometric sign-in on another account.',
  notEnrolled: 'Biometric sign-in is not set up on this device. Please sign in with your password.',
  invalidChallenge: 'This biometric sign-in request is not valid. Please try again.',
  challengeExpired: 'This biometric sign-in request has expired. Please try again.',
  challengeUsed: 'This biometric sign-in request has already been used. Please try again.',
  invalidSignature: 'Biometric verification failed. Please try again or sign in with your password.',
  suspended: 'Your account has been suspended. Please contact customer support.',
  signInInterrupted: 'Biometric sign-in could not be completed. Please sign in with your password.',
  deviceNotFound: 'No biometric sign-in is set up for this device on your account.',
} as const;

export interface BiometricCredentialDto {
  deviceId: string;
  algorithm: string;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
}

export interface BiometricChallengeDto {
  challengeId: string;
  challenge: string;
  /** The exact text to sign (its UTF-8 bytes). */
  signedMessage: string;
  algorithm: string;
  expiresAt: Date;
  expiresInSeconds: number;
}

export interface BiometricRevocationDto {
  deviceId: string;
  revoked: true;
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

/**
 * Device-bound biometric sign-in. Biometric checks happen on the device only; the backend stores the device's public
 * key and accepts a signature over a one-time challenge it issued as proof that the device's biometric-protected
 * private key was used. A successful sign-in issues an ordinary session through `AuthService`.
 */
export class BiometricService {
  constructor(
    private readonly repository: BiometricRepository,
    private readonly authService: AuthService,
    private readonly rateLimiter: BiometricRateLimiter = new BiometricRateLimiter(),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /**
   * Registers (or re-registers) the device's public key for the signed-in customer. The owner is always the
   * authenticated user. A device holds one credential: re-registering by its owner replaces the key; a device whose
   * credential belongs to another account is refused while that credential is active (409).
   */
  async register(
    user: AuthenticatedUser,
    input: BiometricRegisterBody,
  ): Promise<{ credential: BiometricCredentialDto; created: boolean }> {
    if (user.role !== 'CUSTOMER') throw AppError.forbidden(BIOMETRIC_MESSAGES.customersOnly);
    const key = { publicKey: input.publicKey, algorithm: input.algorithm };

    let existing = await this.repository.findCredentialByDeviceId(input.deviceId);
    if (!existing) {
      try {
        const created = await this.repository.createCredential({
          id: generateUuidV7(),
          userId: user.id,
          deviceId: input.deviceId,
          ...key,
        });
        return { credential: this.toDto(created), created: true };
      } catch (error) {
        if (!isUniqueConstraintError(error)) throw error;
        // Registered concurrently: decide again against the row that won.
        existing = await this.repository.findCredentialByDeviceId(input.deviceId);
        if (!existing) throw AppError.conflict(BIOMETRIC_MESSAGES.deviceTaken);
      }
    }

    if (existing.userId === user.id) {
      const unchanged =
        existing.revokedAt === null && existing.publicKey === key.publicKey && existing.algorithm === key.algorithm;
      if (unchanged) return { credential: this.toDto(existing), created: false };

      const updated = await this.repository.updateOwnCredential(existing.id, user.id, key);
      if (!updated) throw AppError.conflict(BIOMETRIC_MESSAGES.deviceTaken);
      return { credential: this.toDto(updated), created: false };
    }

    if (existing.revokedAt === null) throw AppError.conflict(BIOMETRIC_MESSAGES.deviceTaken);

    const replaced = await this.repository.replaceRevokedCredential(existing.id, {
      id: generateUuidV7(),
      userId: user.id,
      deviceId: input.deviceId,
      ...key,
    });
    if (!replaced) throw AppError.conflict(BIOMETRIC_MESSAGES.deviceTaken);
    return { credential: this.toDto(replaced), created: true };
  }

  /**
   * Issues a one-time challenge for the device's active credential (no authentication: this starts a sign-in).
   * Nothing about the account is returned and no token is issued. A new challenge replaces any earlier one.
   */
  async createChallenge(input: BiometricChallengeBody, metadata: RequestMetadata = {}): Promise<BiometricChallengeDto> {
    this.rateLimiter.assertCanRequestChallenge(input.deviceId, metadata.ipAddress);

    const credential = await this.repository.findCredentialWithUser(input.deviceId);
    if (!credential || credential.revokedAt !== null || credential.user.deletedAt !== null || credential.user.role !== 'CUSTOMER') {
      throw AppError.unauthorized(BIOMETRIC_MESSAGES.notEnrolled);
    }

    const now = this.clock();
    const challenge = await this.repository.replaceChallenge({
      id: generateUuidV7(),
      credentialId: credential.id,
      challenge: generateBiometricChallenge(),
      expiresAt: new Date(now.getTime() + BIOMETRIC_CHALLENGE_TTL_MS),
    });

    return {
      challengeId: challenge.id,
      challenge: challenge.challenge,
      signedMessage: buildBiometricSignedMessage(challenge.id, challenge.challenge),
      algorithm: credential.algorithm,
      expiresAt: challenge.expiresAt,
      expiresInSeconds: BIOMETRIC_CHALLENGE_TTL_MS / 1000,
    };
  }

  /**
   * Verifies the device's signature over its challenge and signs the customer in with a new session. The account is
   * taken from the stored credential, never from the request. The challenge is consumed before the signature is
   * checked, so each challenge allows exactly one attempt, whatever its outcome.
   */
  async verify(input: BiometricVerifyBody, metadata: RequestMetadata = {}): Promise<AuthResponseData> {
    const attempt = this.rateLimiter.beginVerification(input.deviceId, metadata.ipAddress);

    const credential = await this.repository.findCredentialWithUser(input.deviceId);
    if (!credential || credential.revokedAt !== null) {
      throw AppError.unauthorized(BIOMETRIC_MESSAGES.notEnrolled);
    }

    const challenge = await this.repository.findChallenge(input.challengeId);
    if (!challenge || challenge.credentialId !== credential.id) {
      throw AppError.unauthorized(BIOMETRIC_MESSAGES.invalidChallenge);
    }

    const now = this.clock();
    if (!(await this.repository.consumeChallenge(challenge.id, credential.id, now))) {
      // The conditional update is the authority; the snapshot only picks the message.
      const expired = challenge.expiresAt.getTime() <= now.getTime();
      throw AppError.unauthorized(
        challenge.usedAt === null && expired ? BIOMETRIC_MESSAGES.challengeExpired : BIOMETRIC_MESSAGES.challengeUsed,
      );
    }

    const message = buildBiometricSignedMessage(challenge.id, challenge.challenge);
    if (!verifyEs256Signature(credential.publicKey, message, input.signature)) {
      throw AppError.unauthorized(BIOMETRIC_MESSAGES.invalidSignature);
    }

    // Account rules apply after the proof, as with a password: only the key holder learns of a suspension.
    const { user } = credential;
    if (user.deletedAt !== null || user.role !== 'CUSTOMER') {
      throw AppError.unauthorized(BIOMETRIC_MESSAGES.notEnrolled);
    }
    if (user.status === 'SUSPENDED') {
      throw AppError.forbidden(BIOMETRIC_MESSAGES.suspended);
    }

    const { tokens, refreshTokenRecord } = this.authService.prepareSession(user, metadata);
    if (!(await this.repository.completeSignIn(user.id, credential.id, refreshTokenRecord, now))) {
      // Revoked, suspended or deleted between the checks above and the transaction: no session was stored.
      throw AppError.unauthorized(BIOMETRIC_MESSAGES.signInInterrupted);
    }
    attempt.succeeded();

    return { user: this.authService.sanitizeUser({ ...user, lastLoginAt: now }), tokens };
  }

  /**
   * Revokes biometric sign-in for one of the signed-in user's devices. Sessions are untouched (signing out is
   * POST /auth/logout). Another user's device, or an unknown one, gives 404; repeating it on an already revoked
   * device of one's own succeeds.
   */
  async revoke(user: AuthenticatedUser, deviceId: string): Promise<BiometricRevocationDto> {
    const credential = await this.repository.findCredentialByDeviceId(deviceId);
    if (!credential || credential.userId !== user.id) {
      throw AppError.notFound(BIOMETRIC_MESSAGES.deviceNotFound);
    }
    if (credential.revokedAt === null) {
      await this.repository.revokeCredential(credential.id, user.id, this.clock());
    }
    return { deviceId: credential.deviceId, revoked: true };
  }

  private toDto(credential: BiometricCredential): BiometricCredentialDto {
    return {
      deviceId: credential.deviceId,
      algorithm: credential.algorithm,
      createdAt: credential.createdAt,
      updatedAt: credential.updatedAt,
      lastUsedAt: credential.lastUsedAt,
    };
  }
}

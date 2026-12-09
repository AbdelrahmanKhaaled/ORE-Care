import type {
  BiometricChallenge,
  BiometricCredential,
  Prisma,
} from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { UserWithProfile } from './auth.repository.js';

export type BiometricCredentialWithUser = BiometricCredential & { user: UserWithProfile };

export interface BiometricKeyData {
  publicKey: string;
  algorithm: string;
}

/** Thrown inside a transaction to roll it back when a conditional write lost a race. */
class BiometricRaceLost extends Error {}

/**
 * Biometric credentials and challenges. Every state change that decides who may sign in is a single conditional
 * write (`UPDATE/DELETE ... WHERE id = ? AND <expected state>`), so the database row lock settles concurrent
 * requests: the same pattern as refresh-token rotation (BG-12).
 */
export class BiometricRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findCredentialByDeviceId(deviceId: string): Promise<BiometricCredential | null> {
    return this.prisma.biometricCredential.findUnique({ where: { deviceId } });
  }

  async findCredentialWithUser(deviceId: string): Promise<BiometricCredentialWithUser | null> {
    return this.prisma.biometricCredential.findUnique({
      where: { deviceId },
      include: { user: { include: { profile: true } } },
    });
  }

  /** Throws a unique-constraint error (P2002) when the device was registered concurrently. */
  async createCredential(data: Prisma.BiometricCredentialUncheckedCreateInput): Promise<BiometricCredential> {
    return this.prisma.biometricCredential.create({ data });
  }

  /**
   * Re-registers a device the user already owns: new key, active again. Outstanding challenges are dropped because
   * they were issued for the previous key. Null when the row is no longer this user's (taken over meanwhile).
   */
  async updateOwnCredential(id: string, userId: string, key: BiometricKeyData): Promise<BiometricCredential | null> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.biometricCredential.updateMany({
        where: { id, userId },
        data: { ...key, revokedAt: null },
      });
      if (updated.count !== 1) return null;
      await tx.biometricChallenge.deleteMany({ where: { credentialId: id } });
      return tx.biometricCredential.findUnique({ where: { id } });
    });
  }

  /**
   * Replaces another account's revoked credential for this device with a new one (a new row, so nothing of the old
   * credential, including its challenges, survives). Null when the old credential is active again, or already gone.
   */
  async replaceRevokedCredential(
    revokedId: string,
    data: Prisma.BiometricCredentialUncheckedCreateInput,
  ): Promise<BiometricCredential | null> {
    return this.prisma.$transaction(async (tx) => {
      const removed = await tx.biometricCredential.deleteMany({ where: { id: revokedId, revokedAt: { not: null } } });
      if (removed.count !== 1) return null;
      return tx.biometricCredential.create({ data });
    });
  }

  /**
   * Revokes the user's own active credential for a device and drops its challenges. False when there is none
   * (unknown device, another user's device, or already revoked). A sign-in racing this either completed first or fails.
   */
  async revokeCredential(id: string, userId: string, revokedAt: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const revoked = await tx.biometricCredential.updateMany({
        where: { id, userId, revokedAt: null },
        data: { revokedAt },
      });
      if (revoked.count !== 1) return false;
      await tx.biometricChallenge.deleteMany({ where: { credentialId: id } });
      return true;
    });
  }

  /** Stores a new challenge and drops every earlier one of the credential, so at most one is ever outstanding. */
  async replaceChallenge(data: Prisma.BiometricChallengeUncheckedCreateInput): Promise<BiometricChallenge> {
    return this.prisma.$transaction(async (tx) => {
      await tx.biometricChallenge.deleteMany({ where: { credentialId: data.credentialId } });
      return tx.biometricChallenge.create({ data });
    });
  }

  async findChallenge(id: string): Promise<BiometricChallenge | null> {
    return this.prisma.biometricChallenge.findUnique({ where: { id } });
  }

  /**
   * Consumes a challenge: `UPDATE ... SET used_at = now WHERE id = ? AND credential_id = ? AND used_at IS NULL AND
   * expires_at > now`. Of any number of concurrent attempts exactly one gets true; expired or used challenges give false.
   */
  async consumeChallenge(id: string, credentialId: string, now: Date): Promise<boolean> {
    const result = await this.prisma.biometricChallenge.updateMany({
      where: { id, credentialId, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    return result.count === 1;
  }

  /**
   * Finishes a verified biometric sign-in in one transaction, writing the session only if, at that moment, the account
   * is still active and not deleted and the credential is still active:
   *   1. `UPDATE users SET last_login_at WHERE id = ? AND deleted_at IS NULL AND status = 'ACTIVE'`
   *   2. `UPDATE biometric_credentials SET last_used_at WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
   *   3. insert the refresh-token row (the same table and BG-12 rotation as every other session).
   * The user row is locked first, as account deletion does, so the two serialize instead of deadlocking. If a step
   * matches no row everything is rolled back and false is returned: revocation, suspension or deletion won the race.
   */
  async completeSignIn(
    userId: string,
    credentialId: string,
    refreshToken: Prisma.RefreshTokenCreateInput,
    now: Date,
  ): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const account = await tx.user.updateMany({
          where: { id: userId, deletedAt: null, status: 'ACTIVE' },
          data: { lastLoginAt: now },
        });
        if (account.count !== 1) throw new BiometricRaceLost();

        const credential = await tx.biometricCredential.updateMany({
          where: { id: credentialId, userId, revokedAt: null },
          data: { lastUsedAt: now },
        });
        if (credential.count !== 1) throw new BiometricRaceLost();

        await tx.refreshToken.create({ data: refreshToken });
      });
      return true;
    } catch (error) {
      if (error instanceof BiometricRaceLost) return false;
      throw error;
    }
  }
}

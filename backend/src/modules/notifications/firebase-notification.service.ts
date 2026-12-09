import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type BatchResponse, type MulticastMessage } from 'firebase-admin/messaging';

import { logger } from '../../common/utils/logger.js';
import type { DeviceTokensRepository } from './device-tokens.repository.js';

/** Name of the single Firebase Admin app this backend creates. */
export const FIREBASE_APP_NAME = 'ore-care-push';

/** FCM accepts at most 500 tokens per multicast request. */
const MULTICAST_LIMIT = 500;

/** Error codes meaning the token will never work again: the row is deleted so it is not retried. */
const UNREGISTERED_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** `data` key holding the recipient's user id on every user-targeted push (BG-17). */
export const TARGET_USER_KEY = 'targetUserId';

/** Keys FCM refuses in the `data` map. */
const RESERVED_DATA_KEY = /^(from|notification|message_type|collapse_key)$|^(google|gcm)\./i;

/** Repository root (this file sits at <root>/backend/{src|dist}/modules/notifications). */
const REPOSITORY_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** The subset of firebase-admin's Messaging used here, so tests can substitute a fake. */
export interface FcmMessagingClient {
  sendEachForMulticast(message: MulticastMessage): Promise<BatchResponse>;
}

/** Flat key/value payload for the app. Only string, number and boolean values are sent; never put personal data here. */
export type PushData = Record<string, unknown>;

export interface PushMessage {
  title: string;
  body: string;
  /** e.g. `{ orderId }` for order events. */
  data?: PushData;
}

export interface PushSendResult {
  /** DISABLED: Firebase is not configured. NO_TARGETS: nobody had a registered device. */
  status: 'SENT' | 'PARTIAL' | 'FAILED' | 'NO_TARGETS' | 'DISABLED';
  targeted: number;
  successCount: number;
  failureCount: number;
  invalidTokensRemoved: number;
}

export interface OfferNotificationInput extends PushMessage {
  /** Send to these users' devices. */
  userIds?: string[];
  /** Or to these device tokens. With neither, every registered device receives it. */
  tokens?: string[];
}

type DeviceTokenStore = Pick<DeviceTokensRepository, 'findTargetsForUsers' | 'findTargetsPage' | 'removeTokens'>;

class ServiceAccountError extends Error {}

/**
 * Resolves the configured service-account path: absolute as given, otherwise from the working directory and then from
 * the repository root (so both `.secrets/firebase-adminsdk.json` and `backend/.secrets/firebase-adminsdk.json` work).
 */
export function resolveServiceAccountPath(configured: string, cwd: string = process.cwd()): string | null {
  if (path.isAbsolute(configured)) return existsSync(configured) ? configured : null;
  const candidates = [path.resolve(cwd, configured), path.resolve(REPOSITORY_ROOT, configured)];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

interface ServiceAccountFile {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** Reads and checks the service-account JSON. Error messages never contain any of the file's content. */
export function loadServiceAccount(file: string): ServiceAccountFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new ServiceAccountError('the service-account file is not readable JSON');
  }
  const account = parsed as Partial<Record<keyof ServiceAccountFile | 'type', unknown>> | null;
  if (!account || typeof account !== 'object' || account.type !== 'service_account') {
    throw new ServiceAccountError('the file is not a Firebase service-account key (type must be "service_account")');
  }
  for (const key of ['project_id', 'client_email', 'private_key'] as const) {
    if (typeof account[key] !== 'string' || !account[key]) {
      throw new ServiceAccountError(`the service-account file has no ${key}`);
    }
  }
  return account as ServiceAccountFile;
}

/** Initializes the Firebase Admin app once per process (a second call reuses it) and returns its messaging client. */
export function initializeFirebaseMessaging(serviceAccountFile: string): { messaging: FcmMessagingClient; projectId: string } {
  const account = loadServiceAccount(serviceAccountFile);
  const app =
    getApps().find((existing) => existing.name === FIREBASE_APP_NAME) ??
    initializeApp(
      {
        credential: cert({ projectId: account.project_id, clientEmail: account.client_email, privateKey: account.private_key }),
        projectId: account.project_id,
      },
      FIREBASE_APP_NAME,
    );
  return { messaging: getMessaging(app), projectId: account.project_id };
}

/** FCM `data` values must be strings; nested objects and nulls are dropped, reserved keys are skipped. */
export function toFcmData(data: PushData | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (RESERVED_DATA_KEY.test(key)) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') out[key] = String(value);
  }
  return out;
}

/** Firebase error code only: messages and stacks are never logged (they may echo request details). */
function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') return error.code;
  return error instanceof ServiceAccountError ? error.message : 'unknown-error';
}

function isUnregisteredToken(error: unknown): boolean {
  const code = errorCode(error);
  if (UNREGISTERED_TOKEN_CODES.has(code)) return true;
  // INVALID_ARGUMENT is per token only when FCM says the token itself is malformed (never for a payload problem).
  const message = typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : '';
  return code === 'messaging/invalid-argument' && /registration token/i.test(message);
}

/**
 * Push notifications through Firebase Cloud Messaging (Android and iOS). Reusable by order events, offers and any
 * future system notification. Every method resolves with a result and never throws for a delivery problem, so a
 * push can never fail the business operation that triggered it.
 */
export class FirebaseNotificationService {
  constructor(
    private readonly deviceTokens: DeviceTokenStore,
    private readonly messaging: FcmMessagingClient | null,
  ) {}

  /**
   * Builds the service from FIREBASE_SERVICE_ACCOUNT_PATH. A missing or invalid credential disables push (logged
   * without any credential content) instead of stopping the API.
   */
  static fromConfig(
    serviceAccountPath: string | undefined,
    deviceTokens: DeviceTokenStore,
    initialize: typeof initializeFirebaseMessaging = initializeFirebaseMessaging,
  ): FirebaseNotificationService {
    if (!serviceAccountPath) {
      logger.info('Push notifications disabled: FIREBASE_SERVICE_ACCOUNT_PATH is not set');
      return new FirebaseNotificationService(deviceTokens, null);
    }
    const file = resolveServiceAccountPath(serviceAccountPath);
    if (!file) {
      logger.error(`Push notifications disabled: no Firebase service-account file at FIREBASE_SERVICE_ACCOUNT_PATH (${serviceAccountPath})`);
      return new FirebaseNotificationService(deviceTokens, null);
    }
    try {
      const { messaging, projectId } = initialize(file);
      logger.info(`Push notifications enabled (Firebase project ${projectId})`);
      return new FirebaseNotificationService(deviceTokens, messaging);
    } catch (error) {
      logger.error(`Push notifications disabled: the Firebase credential could not be loaded (${errorCode(error)})`);
      return new FirebaseNotificationService(deviceTokens, null);
    }
  }

  get enabled(): boolean {
    return this.messaging !== null;
  }

  async sendToUser(userId: string, message: PushMessage): Promise<PushSendResult> {
    return this.sendToUsers([userId], message);
  }

  /**
   * Sends to every device of each user (deleted accounts are never targeted). Each user's devices get their own send
   * carrying `data.targetUserId` = that user's id, so the app can drop a push meant for another account on the device.
   */
  async sendToUsers(userIds: string[], message: PushMessage): Promise<PushSendResult> {
    if (!this.messaging) return emptyResult('DISABLED');
    try {
      const targets = await this.deviceTokens.findTargetsForUsers([...new Set(userIds)]);
      const tokensByUser = new Map<string, string[]>();
      for (const target of targets) tokensByUser.set(target.userId, [...(tokensByUser.get(target.userId) ?? []), target.token]);

      const total = emptyResult('NO_TARGETS');
      for (const [userId, tokens] of tokensByUser) {
        // Set last: the recipient's id always wins over anything the caller put in `data`.
        addResult(total, await this.deliver(tokens, { ...message, data: { ...message.data, [TARGET_USER_KEY]: userId } }));
      }
      return { ...total, status: summarize(total) };
    } catch (error) {
      logger.warn(`Push to ${userIds.length} user(s) failed (${errorCode(error)})`);
      return emptyResult('FAILED');
    }
  }

  /**
   * Promotional / offer push (e.g. a Flash Deal). Goes to the given users or tokens, or to every registered device.
   * `data.type` is set to PROMOTION unless the caller sets it.
   */
  async sendOfferNotification(input: OfferNotificationInput): Promise<PushSendResult> {
    const message: PushMessage = { title: input.title, body: input.body, data: { type: 'PROMOTION', ...input.data } };
    if (input.tokens) return this.sendToTokens(input.tokens, message);
    if (input.userIds) return this.sendToUsers(input.userIds, message);
    if (!this.messaging) return emptyResult('DISABLED');

    const total = emptyResult('NO_TARGETS');
    let afterId: string | null = null;
    try {
      for (;;) {
        const page = await this.deviceTokens.findTargetsPage(afterId, MULTICAST_LIMIT);
        if (page.length === 0) break;
        afterId = page[page.length - 1]!.id;
        addResult(total, await this.sendToTokens(page.map((target) => target.token), message));
        if (page.length < MULTICAST_LIMIT) break;
      }
    } catch (error) {
      logger.warn(`Offer broadcast stopped early (${errorCode(error)})`);
    }
    return { ...total, status: summarize(total) };
  }

  /**
   * Sends to explicit tokens (deduplicated, in batches of 500) and deletes the ones FCM reports as unregistered. These
   * devices have no individual recipient here, so a `targetUserId` in `data` is removed rather than sent to all of them.
   */
  async sendToTokens(tokens: string[], message: PushMessage): Promise<PushSendResult> {
    const { [TARGET_USER_KEY]: _ignored, ...data } = message.data ?? {};
    return this.deliver(tokens, { ...message, data });
  }

  private async deliver(tokens: string[], message: PushMessage): Promise<PushSendResult> {
    if (!this.messaging) return emptyResult('DISABLED');
    const unique = [...new Set(tokens.filter((token) => typeof token === 'string' && token.trim()))];
    if (unique.length === 0) return emptyResult('NO_TARGETS');

    const result = emptyResult('NO_TARGETS');
    result.targeted = unique.length;
    const invalid: string[] = [];
    const data = toFcmData(message.data);

    for (let start = 0; start < unique.length; start += MULTICAST_LIMIT) {
      const batch = unique.slice(start, start + MULTICAST_LIMIT);
      try {
        const response = await this.messaging.sendEachForMulticast({
          tokens: batch,
          notification: { title: message.title, body: message.body },
          data,
          android: { priority: 'high', notification: { sound: 'default' } },
          apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
        });
        result.successCount += response.successCount;
        result.failureCount += response.failureCount;
        response.responses.forEach((item, index) => {
          if (!item.success && isUnregisteredToken(item.error)) invalid.push(batch[index]!);
        });
        const otherFailures = response.responses.filter((item) => !item.success && !isUnregisteredToken(item.error));
        if (otherFailures.length > 0) {
          const codes = [...new Set(otherFailures.map((item) => errorCode(item.error)))].join(', ');
          logger.warn(`Push delivery failed for ${otherFailures.length} device(s) (${codes})`);
        }
      } catch (error) {
        result.failureCount += batch.length;
        logger.warn(`Push batch of ${batch.length} device(s) failed (${errorCode(error)})`);
      }
    }

    if (invalid.length > 0) {
      try {
        result.invalidTokensRemoved = await this.deviceTokens.removeTokens(invalid);
      } catch (error) {
        logger.warn(`Could not remove ${invalid.length} unregistered device token(s) (${errorCode(error)})`);
      }
    }
    return { ...result, status: summarize(result) };
  }
}

function addResult(total: PushSendResult, result: PushSendResult): void {
  total.targeted += result.targeted;
  total.successCount += result.successCount;
  total.failureCount += result.failureCount;
  total.invalidTokensRemoved += result.invalidTokensRemoved;
}

function emptyResult(status: PushSendResult['status']): PushSendResult {
  return { status, targeted: 0, successCount: 0, failureCount: 0, invalidTokensRemoved: 0 };
}

function summarize(result: PushSendResult): PushSendResult['status'] {
  if (result.targeted === 0) return 'NO_TARGETS';
  if (result.successCount === result.targeted) return 'SENT';
  return result.successCount > 0 ? 'PARTIAL' : 'FAILED';
}

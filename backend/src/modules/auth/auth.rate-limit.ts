import { AppError } from '../../common/errors/AppError.js';
import { type RateLimitRule, SlidingWindowRateLimiter } from '../../common/utils/rate-limiter.js';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export const OTP_RATE_LIMITS = {
  requestPerPhone: { limit: 5, windowMs: FIFTEEN_MINUTES_MS },
  requestPerIp: { limit: 30, windowMs: FIFTEEN_MINUTES_MS },
  verifyFailuresPerPhone: { limit: 10, windowMs: FIFTEEN_MINUTES_MS },
  verifyFailuresPerIp: { limit: 50, windowMs: FIFTEEN_MINUTES_MS },
  loginFailuresPerPhone: { limit: 10, windowMs: FIFTEEN_MINUTES_MS },
  loginFailuresPerIp: { limit: 50, windowMs: FIFTEEN_MINUTES_MS },
} as const satisfies Record<string, RateLimitRule>;

// Messages are identical for every key and account state so a 429 reveals nothing about the phone.
const REQUEST_LIMIT_MESSAGE = 'Too many verification code requests. Please wait a few minutes and try again.';
const VERIFY_LIMIT_MESSAGE = 'Too many verification attempts. Please wait a few minutes and try again.';
const LOGIN_LIMIT_MESSAGE = 'Too many sign-in attempts. Please wait a few minutes and try again.';

export interface OtpVerificationAttempt {
  /** Returns the attempt to the budget once the code was accepted. */
  succeeded(): void;
}

export interface OtpRateLimiterOptions {
  enabled?: boolean;
  limiter?: SlidingWindowRateLimiter;
}

/**
 * Throttles customer OTP traffic per phone number and per client IP. Verification attempts are
 * counted before the code is checked, so a burst of concurrent guesses cannot slip past the limit.
 */
export class OtpRateLimiter {
  private readonly enabled: boolean;
  private readonly limiter: SlidingWindowRateLimiter;

  constructor({ enabled = true, limiter = new SlidingWindowRateLimiter() }: OtpRateLimiterOptions = {}) {
    this.enabled = enabled;
    this.limiter = limiter;
  }

  assertCanRequest(phoneE164: string, ipAddress: string | undefined): void {
    if (!this.enabled) return;
    const decision = this.limiter.consume([
      { key: requestPhoneKey(phoneE164), rule: OTP_RATE_LIMITS.requestPerPhone },
      { key: requestIpKey(ipAddress), rule: OTP_RATE_LIMITS.requestPerIp },
    ]);
    if (!decision.allowed) throw tooManyRequests(REQUEST_LIMIT_MESSAGE, decision.retryAfterMs);
  }

  beginVerification(phoneE164: string, ipAddress: string | undefined): OtpVerificationAttempt {
    if (!this.enabled) return { succeeded: () => undefined };
    const phoneKey = verifyPhoneKey(phoneE164);
    const ipKey = verifyIpKey(ipAddress);
    const decision = this.limiter.consume([
      { key: phoneKey, rule: OTP_RATE_LIMITS.verifyFailuresPerPhone },
      { key: ipKey, rule: OTP_RATE_LIMITS.verifyFailuresPerIp },
    ]);
    if (!decision.allowed) throw tooManyRequests(VERIFY_LIMIT_MESSAGE, decision.retryAfterMs);

    return {
      succeeded: () => {
        this.limiter.reset(phoneKey);
        this.limiter.refund(ipKey);
      },
    };
  }

  /** Password sign-in shares the verification pattern: counted up front, returned on success. */
  beginLogin(phoneE164: string, ipAddress: string | undefined): OtpVerificationAttempt {
    if (!this.enabled) return { succeeded: () => undefined };
    const phoneKey = loginPhoneKey(phoneE164);
    const ipKey = loginIpKey(ipAddress);
    const decision = this.limiter.consume([
      { key: phoneKey, rule: OTP_RATE_LIMITS.loginFailuresPerPhone },
      { key: ipKey, rule: OTP_RATE_LIMITS.loginFailuresPerIp },
    ]);
    if (!decision.allowed) throw tooManyRequests(LOGIN_LIMIT_MESSAGE, decision.retryAfterMs);

    return {
      succeeded: () => {
        this.limiter.reset(phoneKey);
        this.limiter.refund(ipKey);
      },
    };
  }
}

function tooManyRequests(message: string, retryAfterMs: number): AppError {
  return AppError.tooManyRequests(message, { retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) });
}

const requestPhoneKey = (phoneE164: string) => `otp:request:phone:${phoneE164}`;
const requestIpKey = (ipAddress: string | undefined) => `otp:request:ip:${ipAddress || 'unknown'}`;
const verifyPhoneKey = (phoneE164: string) => `otp:verify:phone:${phoneE164}`;
const verifyIpKey = (ipAddress: string | undefined) => `otp:verify:ip:${ipAddress || 'unknown'}`;
const loginPhoneKey = (phoneE164: string) => `login:phone:${phoneE164}`;
const loginIpKey = (ipAddress: string | undefined) => `login:ip:${ipAddress || 'unknown'}`;

export const BIOMETRIC_RATE_LIMITS = {
  challengePerDevice: { limit: 20, windowMs: FIFTEEN_MINUTES_MS },
  challengePerIp: { limit: 60, windowMs: FIFTEEN_MINUTES_MS },
  verifyFailuresPerDevice: { limit: 10, windowMs: FIFTEEN_MINUTES_MS },
  verifyFailuresPerIp: { limit: 50, windowMs: FIFTEEN_MINUTES_MS },
} as const satisfies Record<string, RateLimitRule>;

const BIOMETRIC_CHALLENGE_LIMIT_MESSAGE = 'Too many biometric sign-in requests. Please wait a few minutes and try again.';
const BIOMETRIC_VERIFY_LIMIT_MESSAGE = 'Too many biometric sign-in attempts. Please wait a few minutes and try again.';

/**
 * Throttles the two unauthenticated biometric endpoints per device and per client IP. Verification attempts are
 * counted up front and returned on success, like password sign-in.
 */
export class BiometricRateLimiter {
  private readonly enabled: boolean;
  private readonly limiter: SlidingWindowRateLimiter;

  constructor({ enabled = true, limiter = new SlidingWindowRateLimiter() }: OtpRateLimiterOptions = {}) {
    this.enabled = enabled;
    this.limiter = limiter;
  }

  assertCanRequestChallenge(deviceId: string, ipAddress: string | undefined): void {
    if (!this.enabled) return;
    const decision = this.limiter.consume([
      { key: `biometric:challenge:device:${deviceId}`, rule: BIOMETRIC_RATE_LIMITS.challengePerDevice },
      { key: `biometric:challenge:ip:${ipAddress || 'unknown'}`, rule: BIOMETRIC_RATE_LIMITS.challengePerIp },
    ]);
    if (!decision.allowed) throw tooManyRequests(BIOMETRIC_CHALLENGE_LIMIT_MESSAGE, decision.retryAfterMs);
  }

  beginVerification(deviceId: string, ipAddress: string | undefined): OtpVerificationAttempt {
    if (!this.enabled) return { succeeded: () => undefined };
    const deviceKey = `biometric:verify:device:${deviceId}`;
    const ipKey = `biometric:verify:ip:${ipAddress || 'unknown'}`;
    const decision = this.limiter.consume([
      { key: deviceKey, rule: BIOMETRIC_RATE_LIMITS.verifyFailuresPerDevice },
      { key: ipKey, rule: BIOMETRIC_RATE_LIMITS.verifyFailuresPerIp },
    ]);
    if (!decision.allowed) throw tooManyRequests(BIOMETRIC_VERIFY_LIMIT_MESSAGE, decision.retryAfterMs);

    return {
      succeeded: () => {
        this.limiter.reset(deviceKey);
        this.limiter.refund(ipKey);
      },
    };
  }
}

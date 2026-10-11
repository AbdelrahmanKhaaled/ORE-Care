import type { OtpChannel } from "@/types/auth";

export type VerificationIntent = "signup" | "reset";

/**
 * Hand-off from the form step to the code step. Tab-scoped `sessionStorage` keeps it across a
 * reload; it holds no credentials (the password stays on the server with the pending code)
 * and is cleared as soon as the code is verified.
 */
export interface PendingVerification {
  intent: VerificationIntent;
  phoneE164: string;
  channel: OtpChannel;
  /** Epoch ms when the code expires (backend `expiresInSeconds`). */
  expiresAt: number;
  /** Epoch ms when the code was sent, for the resend cooldown. */
  sentAt: number;
  next?: string;
  /** Only returned by a non-production backend. */
  mockOtp?: string;
}

const STORAGE_KEY = "ore-care:pending-verification";
const CHANGE_EVENT = "ore-care:pending-verification-change";

export function savePendingVerification(value: PendingVerification): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Private mode without storage: the code page falls back to asking for the number again.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function clearPendingVerification(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Raw snapshot string, so `useSyncExternalStore` compares a stable primitive. */
export function readPendingSnapshot(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function subscribePending(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function parsePendingVerification(raw: string | null): PendingVerification | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingVerification>;
    if (
      (value.intent !== "signup" && value.intent !== "reset") ||
      typeof value.phoneE164 !== "string" ||
      typeof value.expiresAt !== "number" ||
      typeof value.sentAt !== "number"
    ) {
      return null;
    }
    return value as PendingVerification;
  } catch {
    return null;
  }
}

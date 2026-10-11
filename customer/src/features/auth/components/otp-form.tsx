"use client";

import { MessageCircle, PencilLine, ShieldCheck, TimerReset } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, describedBy } from "@/components/ui/field";
import { OtpInput } from "@/components/ui/otp-input";
import { PasswordInput } from "@/components/ui/password-input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSendCode, useVerifyCode } from "@/features/auth/hooks/use-auth-mutations";
import { useHydrated } from "@/features/auth/hooks/use-hydrated";
import { useNow } from "@/features/auth/hooks/use-now";
import { withNext } from "@/features/auth/lib/auth-routes";
import {
  clearPendingVerification,
  parsePendingVerification,
  readPendingSnapshot,
  subscribePending,
  type PendingVerification,
  type VerificationIntent,
} from "@/features/auth/lib/pending-verification";
import { OTP_LENGTH, PASSWORD_HINT, newPasswordSchema, otpSchema } from "@/features/auth/schemas/auth.schema";
import { firstNameOf } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { maskPhone } from "@/lib/phone";
import { safeNextPath } from "@/lib/safe-redirect";
import { errorMessage } from "@/types/api-error";

export const RESEND_COOLDOWN_SECONDS = 30;
const SERVER_SNAPSHOT = "__server__";

const START_PATH: Record<VerificationIntent, string> = { signup: "/signup", reset: "/forgot-password" };

function formatSeconds(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** The WhatsApp code step: finishes sign-up, or (for `reset`) sets a new password. */
export function OtpForm({ intent = "signup" }: { intent?: VerificationIntent }) {
  const snapshot = useSyncExternalStore(subscribePending, readPendingSnapshot, () => SERVER_SNAPSHOT);
  // Held here because a verified code clears the pending record before navigation finishes.
  const [completed, setCompleted] = useState(false);

  if (completed) return <VerifiedNotice />;
  if (snapshot === SERVER_SNAPSHOT) return <OtpFormSkeleton />;

  const pending = parsePendingVerification(snapshot);
  if (!pending || pending.intent !== intent) return <MissingVerification intent={intent} />;

  // Keyed by send time so a resent code starts from a clean form.
  return <OtpEntry key={pending.sentAt} pending={pending} onVerified={() => setCompleted(true)} />;
}

function OtpEntry({ pending, onVerified }: { pending: PendingVerification; onVerified: () => void }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const now = useNow();
  const verify = useVerifyCode();
  const resend = useSendCode();
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string>();
  const [error, setError] = useState<string>();

  const isReset = pending.intent === "reset";
  const secondsToExpiry = now ? Math.max(0, Math.ceil((pending.expiresAt - now) / 1000)) : null;
  const secondsToResend = now
    ? Math.max(0, Math.ceil((pending.sentAt + RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000))
    : RESEND_COOLDOWN_SECONDS;
  const expired = secondsToExpiry === 0;
  const changeNumberHref = withNext(START_PATH[pending.intent], pending.next);

  async function submit(value: string) {
    if (verify.isPending || verify.isSuccess) return;
    const parsed = otpSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    const password = isReset ? newPasswordSchema.safeParse(newPassword) : null;
    if (password && !password.success) {
      setPasswordError(password.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    setPasswordError(undefined);

    try {
      const session = await verify.mutateAsync({
        intent: pending.intent,
        phone: pending.phoneE164,
        otpCode: parsed.data,
        ...(password?.success && { password: password.data }),
      });
      onVerified();
      clearPendingVerification();

      const firstName = firstNameOf(session.user.fullName);
      if (isReset) {
        notifySuccess("Your password is updated", "You're signed in. Use the new password next time.");
      } else {
        notifySuccess(`Welcome to ORÈ CARE${firstName ? `, ${firstName}` : ""}!`, "Your account is ready.");
      }
      router.replace(safeNextPath(pending.next));
    } catch (verifyError) {
      setCode("");
      setError(errorMessage(verifyError, "We couldn't verify that code. Please try again."));
    }
  }

  async function onResend() {
    setError(undefined);
    try {
      await resend.mutateAsync({ intent: pending.intent, phoneE164: pending.phoneE164, next: pending.next });
      notifySuccess("A new code is on its way", "Check WhatsApp for your latest code.");
    } catch (resendError) {
      setError(errorMessage(resendError, "We couldn't send a new code. Please try again."));
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(code);
  }

  const showTestCode = Boolean(pending.mockOtp) && process.env.NODE_ENV !== "production";
  const submitLabel = isReset ? "Reset password" : "Verify & continue";

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <div className="flex items-center gap-3 rounded-card border border-line bg-lavender p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
          <MessageCircle aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[0.8125rem] text-muted">
            {isReset ? "Reset code sent on WhatsApp to" : "Code sent on WhatsApp to"}
          </p>
          <p className="font-bold whitespace-nowrap text-ink sm:tracking-wide" data-testid="otp-phone">
            {maskPhone(pending.phoneE164)}
          </p>
        </div>
        <Link
          href={changeNumberHref}
          aria-label="Change number"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-brand-600 transition-colors hover:bg-surface"
        >
          <PencilLine aria-hidden="true" className="size-4" />
          <span className="max-sm:sr-only">Change</span>
        </Link>
      </div>

      {showTestCode ? (
        <Alert tone="warning" title="Test mode">
          The API is using mock OTP delivery. Your code is <strong className="tracking-widest">{pending.mockOtp}</strong>.
        </Alert>
      ) : null}

      <div className="flex flex-col gap-3">
        <p id="otp-label" className="text-sm font-semibold text-ink">
          Enter the {OTP_LENGTH}-digit code
        </p>
        <OtpInput
          value={code}
          onChange={(value) => {
            setCode(value);
            if (error) setError(undefined);
          }}
          onComplete={isReset ? undefined : (value) => void submit(value)}
          length={OTP_LENGTH}
          invalid={Boolean(error)}
          disabled={verify.isPending || !hydrated}
          describedBy={error ? "otp-error" : "otp-label"}
          autoFocus
        />
        {error ? (
          <p id="otp-error" role="alert" className="text-[0.8125rem] font-medium text-danger">
            {error}
          </p>
        ) : null}
        <p className="text-[0.8125rem] text-muted" aria-live="polite">
          {secondsToExpiry === null ? (
            "\u00a0"
          ) : expired ? (
            <span className="font-semibold text-warning">This code has expired. Request a new one below.</span>
          ) : (
            <>
              Code expires in <span className="font-semibold text-ink tabular-nums">{formatSeconds(secondsToExpiry)}</span>
            </>
          )}
        </p>
      </div>

      {isReset ? (
        <Field id="newPassword" label="New password" error={passwordError} hint={PASSWORD_HINT}>
          <PasswordInput
            id="newPassword"
            name="newPassword"
            autoComplete="new-password"
            placeholder="Create a new password"
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              if (passwordError) setPasswordError(undefined);
            }}
            aria-invalid={passwordError ? true : undefined}
            aria-describedby={describedBy("newPassword", { error: passwordError, hint: PASSWORD_HINT })}
            maxLength={64}
            required
          />
        </Field>
      ) : null}

      <Button
        type="submit"
        size="lg"
        block
        loading={verify.isPending}
        disabled={!hydrated || code.length < OTP_LENGTH || (isReset && !newPassword)}
      >
        {verify.isPending ? "Verifying…" : submitLabel}
      </Button>

      <div className="flex items-center justify-center gap-2 text-sm text-muted">
        <span>Didn&apos;t get a code?</span>
        {secondsToResend > 0 && !expired ? (
          <span className="font-semibold text-ink-soft tabular-nums">Resend in {formatSeconds(secondsToResend)}</span>
        ) : (
          <Button variant="link" onClick={onResend} loading={resend.isPending} disabled={!hydrated}>
            {resend.isPending ? null : <TimerReset aria-hidden="true" />}
            Resend code
          </Button>
        )}
      </div>
    </form>
  );
}

function VerifiedNotice() {
  return (
    <div role="status" className="flex animate-scale-in flex-col items-center gap-4 py-10 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
        <ShieldCheck aria-hidden="true" className="size-8" />
      </span>
      <p className="text-lg font-bold text-ink">You&apos;re verified</p>
      <p className="flex items-center gap-2 text-sm text-muted">
        <Spinner /> Taking you in…
      </p>
    </div>
  );
}

function OtpFormSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden="true">
      <Skeleton className="h-18 rounded-card" />
      <div className="flex justify-between gap-3">
        {Array.from({ length: OTP_LENGTH }, (_, index) => (
          <Skeleton key={index} className="aspect-square w-full max-w-15 rounded-field" />
        ))}
      </div>
      <Skeleton className="h-14 rounded-full" />
    </div>
  );
}

function MissingVerification({ intent }: { intent: VerificationIntent }) {
  return (
    <EmptyState
      icon={TimerReset}
      title="Let's send you a code"
      description="Your verification session has ended. Start again to get a fresh WhatsApp code."
      className="py-6"
      action={
        intent === "reset" ? (
          <>
            <ButtonLink href="/forgot-password">Reset password</ButtonLink>
            <ButtonLink href="/login" variant="outline">
              Sign in
            </ButtonLink>
          </>
        ) : (
          <>
            <ButtonLink href="/signup">Create account</ButtonLink>
            <ButtonLink href="/login" variant="outline">
              Sign in
            </ButtonLink>
          </>
        )
      }
    />
  );
}

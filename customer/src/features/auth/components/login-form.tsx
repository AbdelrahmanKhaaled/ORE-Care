"use client";

import { ArrowRight, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, describedBy } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/password-input";
import { CountryPhoneInput } from "@/components/ui/phone-input";
import { AuthSwitchLink } from "@/features/auth/components/auth-switch-link";
import { useLogin } from "@/features/auth/hooks/use-auth-mutations";
import { useHydrated } from "@/features/auth/hooks/use-hydrated";
import { readNextParam } from "@/features/auth/lib/auth-routes";
import { fieldErrorsOf, loginSchema } from "@/features/auth/schemas/auth.schema";
import { firstNameOf } from "@/lib/format";
import { notifySuccess } from "@/lib/notify";
import { DEFAULT_PHONE_COUNTRY, type PhoneCountryCode } from "@/lib/phone";
import { safeNextPath } from "@/lib/safe-redirect";
import { errorMessage } from "@/types/api-error";

type LoginField = "phone" | "password";

export function LoginForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  const signIn = useLogin();
  const [country, setCountry] = useState<PhoneCountryCode>(DEFAULT_PHONE_COUNTRY);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Partial<Record<LoginField, string>>>({});
  const [formError, setFormError] = useState<string>();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signIn.isPending || signIn.isSuccess) return;
    const parsed = loginSchema.safeParse({ country, phone, password });
    if (!parsed.success) {
      setErrors(fieldErrorsOf<LoginField>(parsed.error));
      return;
    }
    setErrors({});
    setFormError(undefined);

    try {
      const session = await signIn.mutateAsync({ phone: parsed.data.phone, password: parsed.data.password });
      const firstName = firstNameOf(session.user.fullName);
      notifySuccess(`Welcome back${firstName ? `, ${firstName}` : ""}!`);
      router.replace(safeNextPath(readNextParam()));
    } catch (requestError) {
      setPassword("");
      setFormError(errorMessage(requestError, "We couldn't sign you in. Please try again."));
    }
  }

  return (
    // POST so the credentials can never end up in the URL if the form submits before hydration.
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
      {formError ? (
        <Alert tone="danger" title="Couldn't sign in">
          {formError}
        </Alert>
      ) : null}

      <Field id="phone" label="Mobile number" error={errors.phone}>
        <CountryPhoneInput
          id="phone"
          name="phone"
          autoComplete="username"
          country={country}
          onCountryChange={setCountry}
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          aria-invalid={errors.phone ? true : undefined}
          aria-describedby={describedBy("phone", { error: errors.phone })}
          enterKeyHint="next"
          required
          autoFocus
        />
      </Field>

      <Field
        id="password"
        label="Password"
        error={errors.password}
        action={
          <span className="text-sm">
            <AuthSwitchLink href="/forgot-password">Forgot password?</AuthSwitchLink>
          </span>
        }
      >
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          placeholder="Your password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={describedBy("password", { error: errors.password })}
          enterKeyHint="go"
          required
        />
      </Field>

      <Button type="submit" size="lg" block loading={signIn.isPending} disabled={!hydrated} className="mt-1">
        {signIn.isPending ? "Signing in…" : "Sign in"}
        {signIn.isPending ? null : <ArrowRight aria-hidden="true" />}
      </Button>

      <p className="flex items-start justify-center gap-2 text-center text-xs text-muted">
        <KeyRound aria-hidden="true" className="mt-px size-4 shrink-0 text-brand-500" />
        <span>
          Joined before passwords? Use <span className="font-semibold text-ink-soft">Forgot password</span> once to
          set one with a WhatsApp code.
        </span>
      </p>
    </form>
  );
}

"use client";

import { ArrowRight, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, describedBy } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { CountryPhoneInput } from "@/components/ui/phone-input";
import { AuthSwitchLink } from "@/features/auth/components/auth-switch-link";
import { useSendCode } from "@/features/auth/hooks/use-auth-mutations";
import { useHydrated } from "@/features/auth/hooks/use-hydrated";
import { readNextParam, verifyPathFor } from "@/features/auth/lib/auth-routes";
import { PASSWORD_HINT, fieldErrorsOf, signupSchema } from "@/features/auth/schemas/auth.schema";
import { DEFAULT_PHONE_COUNTRY, type PhoneCountryCode } from "@/lib/phone";
import { isApiError, errorMessage } from "@/types/api-error";

type SignupField = "fullName" | "phone" | "password" | "acceptTerms";

/** Mirrors the app: name, phone and password, then a WhatsApp code creates the account. */
export function SignupForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  const sendCode = useSendCode();
  const [fullName, setFullName] = useState("");
  const [country, setCountry] = useState<PhoneCountryCode>(DEFAULT_PHONE_COUNTRY);
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<SignupField, string>>>({});
  const [formError, setFormError] = useState<string>();
  const [phoneTaken, setPhoneTaken] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = signupSchema.safeParse({ fullName, country, phone, password, acceptTerms });
    if (!parsed.success) {
      setErrors(fieldErrorsOf<SignupField>(parsed.error));
      return;
    }
    setErrors({});
    setFormError(undefined);
    setPhoneTaken(false);

    const next = readNextParam();
    try {
      await sendCode.mutateAsync({
        intent: "signup",
        phoneE164: parsed.data.phone,
        fullName: parsed.data.fullName,
        password: parsed.data.password,
        next,
      });
      router.push(verifyPathFor(next));
    } catch (requestError) {
      setPhoneTaken(isApiError(requestError) && requestError.status === 409);
      setFormError(errorMessage(requestError, "We couldn't send your code. Please try again."));
    }
  }

  const phoneHint = "We'll send a verification code to this number on WhatsApp.";
  const phoneError = errors.phone ?? formError;

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
      <Field id="fullName" label="Full name" error={errors.fullName}>
        <Input
          id="fullName"
          name="fullName"
          autoComplete="name"
          placeholder="Nour Hassan"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          aria-invalid={errors.fullName ? true : undefined}
          aria-describedby={describedBy("fullName", { error: errors.fullName })}
          leading={<UserRound />}
          enterKeyHint="next"
          maxLength={120}
          required
          autoFocus
        />
      </Field>

      <Field id="phone" label="Mobile number" error={phoneError} hint={phoneHint}>
        <CountryPhoneInput
          id="phone"
          name="phone"
          country={country}
          onCountryChange={setCountry}
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          aria-invalid={phoneError ? true : undefined}
          aria-describedby={describedBy("phone", { error: phoneError, hint: phoneHint })}
          enterKeyHint="next"
          required
        />
      </Field>
      {phoneTaken ? (
        <p className="-mt-3 text-[0.8125rem] text-muted">
          Is this you? <AuthSwitchLink href="/login">Sign in</AuthSwitchLink> or{" "}
          <AuthSwitchLink href="/forgot-password">reset your password</AuthSwitchLink>.
        </p>
      ) : null}

      <Field id="password" label="Password" error={errors.password} hint={PASSWORD_HINT}>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          placeholder="Create a password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={describedBy("password", { error: errors.password, hint: PASSWORD_HINT })}
          enterKeyHint="send"
          maxLength={64}
          required
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <Checkbox
          id="acceptTerms"
          name="acceptTerms"
          checked={acceptTerms}
          onChange={(event) => setAcceptTerms(event.target.checked)}
          aria-invalid={errors.acceptTerms ? true : undefined}
          aria-describedby={errors.acceptTerms ? "acceptTerms-error" : undefined}
          label={
            <>
              I agree to the <span className="font-semibold text-ink">Terms of Service</span> and{" "}
              <span className="font-semibold text-ink">Privacy Policy</span>.
            </>
          }
        />
        {errors.acceptTerms ? (
          <p id="acceptTerms-error" role="alert" className="pl-8 text-[0.8125rem] font-medium text-danger">
            {errors.acceptTerms}
          </p>
        ) : null}
      </div>

      <Button type="submit" size="lg" block loading={sendCode.isPending} disabled={!hydrated} className="mt-1">
        {sendCode.isPending ? "Sending code…" : "Create account"}
        {sendCode.isPending ? null : <ArrowRight aria-hidden="true" />}
      </Button>
    </form>
  );
}

"use client";

import { ArrowRight, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Field, describedBy } from "@/components/ui/field";
import { CountryPhoneInput } from "@/components/ui/phone-input";
import { useSendCode } from "@/features/auth/hooks/use-auth-mutations";
import { useHydrated } from "@/features/auth/hooks/use-hydrated";
import { readNextParam, resetPathFor } from "@/features/auth/lib/auth-routes";
import { fieldErrorsOf, forgotPasswordSchema } from "@/features/auth/schemas/auth.schema";
import { DEFAULT_PHONE_COUNTRY, type PhoneCountryCode } from "@/lib/phone";
import { errorMessage } from "@/types/api-error";

export function ForgotPasswordForm() {
  const router = useRouter();
  const hydrated = useHydrated();
  const sendCode = useSendCode();
  const [country, setCountry] = useState<PhoneCountryCode>(DEFAULT_PHONE_COUNTRY);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string>();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = forgotPasswordSchema.safeParse({ country, phone });
    if (!parsed.success) {
      setError(fieldErrorsOf<"phone">(parsed.error).phone);
      return;
    }
    setError(undefined);

    const next = readNextParam();
    try {
      await sendCode.mutateAsync({ intent: "reset", phoneE164: parsed.data.phone, next });
      router.push(resetPathFor(next));
    } catch (requestError) {
      setError(errorMessage(requestError, "We couldn't send your code. Please try again."));
    }
  }

  const hint = "If this number has an account, a reset code arrives on WhatsApp.";

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
      <Field id="phone" label="Mobile number" error={error} hint={hint}>
        <CountryPhoneInput
          id="phone"
          name="phone"
          autoComplete="username"
          country={country}
          onCountryChange={setCountry}
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy("phone", { error, hint })}
          enterKeyHint="send"
          required
          autoFocus
        />
      </Field>

      <Button type="submit" size="lg" block loading={sendCode.isPending} disabled={!hydrated}>
        {sendCode.isPending ? "Sending code…" : "Send reset code"}
        {sendCode.isPending ? null : <ArrowRight aria-hidden="true" />}
      </Button>

      <p className="flex items-center justify-center gap-2 text-xs text-muted">
        <MessageCircle aria-hidden="true" className="size-4 text-success" />
        Codes arrive on WhatsApp
      </p>
    </form>
  );
}

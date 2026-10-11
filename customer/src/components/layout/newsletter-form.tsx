"use client";

import { Send } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { notifyInfo } from "@/lib/notify";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** There is no newsletter service yet: the form validates the address and says sign-up opens soon. */
export function NewsletterForm() {
  const id = useId();
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(email.trim())) {
      setError("Enter a valid email address");
      return;
    }
    if (!consent) {
      setError("Please agree to receive emails first");
      return;
    }
    setError(null);
    notifyInfo("Newsletter sign-up opens soon", "Thanks for your interest — we'll be in touch when it launches.");
  };

  return (
    <form aria-label="Join our newsletter" noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
      <label htmlFor={`${id}-email`} className="sr-only">
        Email address
      </label>
      <div className="flex gap-2">
        <input
          id={`${id}-email`}
          type="email"
          autoComplete="email"
          placeholder="Enter your email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface px-4 text-sm text-ink outline-none placeholder:text-subtle focus-visible:border-brand-500 focus-visible:ring-2 focus-visible:ring-brand-500/25"
        />
        <Button type="submit" size="md" className="px-5">
          <Send aria-hidden="true" className="sm:hidden" />
          <span className="max-sm:sr-only">Subscribe</span>
        </Button>
      </div>
      <label className="flex items-start gap-2 text-xs text-muted">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => {
            setConsent(event.target.checked);
            setError(null);
          }}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand-600)]"
        />
        I agree to receive beauty tips, offers and updates from ORÈ CARE.
      </label>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-semibold text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}

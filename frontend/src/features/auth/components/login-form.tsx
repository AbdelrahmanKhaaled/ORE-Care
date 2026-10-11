"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { notifyError } from "@/lib/notify";
import { loginAdmin } from "@/services/auth.service";
import { useAuthStore } from "@/stores/auth.store";

const loginSchema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

/** Only same-origin absolute paths are accepted, so `?next=` cannot redirect off-site. */
function safeNextPath(search: string): string {
  const next = new URLSearchParams(search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

const subscribeNoop = () => () => {};

export function LoginForm() {
  const router = useRouter();
  const setSession = useAuthStore((state) => state.setSession);
  const [showPassword, setShowPassword] = useState(false);
  // false in the server HTML, true once hydrated: a native submit before then would bypass the handler.
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: LoginValues) {
    try {
      const session = await loginAdmin(values);
      setSession(session.user, session.accessToken);
      router.replace(safeNextPath(window.location.search));
    } catch (error) {
      notifyError(error, "Sign in failed");
    }
  }

  return (
    // POST so credentials can never end up in the URL, history or server logs.
    <form method="post" className="flex flex-col gap-5" onSubmit={handleSubmit(onSubmit)} noValidate>
      <FieldGroup>
        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            enterKeyHint="next"
            required
            aria-invalid={errors.email ? true : undefined}
            placeholder="admin@orecare.com"
            {...register("email")}
          />
          <FieldError errors={[errors.email]} />
        </Field>
        <Field data-invalid={errors.password ? true : undefined}>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="current-password">Password</FieldLabel>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={showPassword}
              aria-controls="current-password"
              onClick={() => setShowPassword((current) => !current)}
            >
              {showPassword ? <EyeOffIcon data-icon="inline-start" /> : <EyeIcon data-icon="inline-start" />}
              {showPassword ? "Hide" : "Show"}
            </Button>
          </div>
          <Input
            id="current-password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            enterKeyHint="done"
            required
            aria-invalid={errors.password ? true : undefined}
            {...register("password")}
          />
          <FieldError errors={[errors.password]} />
        </Field>
      </FieldGroup>
      <Button type="submit" disabled={isSubmitting || !hydrated} className="w-full">
        {isSubmitting ? <Spinner data-icon="inline-start" /> : null}
        Sign in
      </Button>
    </form>
  );
}

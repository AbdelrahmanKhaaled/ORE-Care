"use client";

import { Pencil } from "lucide-react";
import { type FormEvent, type ReactNode, useRef, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, describedBy } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useUpdateProfile } from "@/features/account/hooks/use-profile";
import {
  GENDER_LABELS,
  profileChanges,
  profileFormValues,
  profileSaveErrors,
  profileSchema,
  type ProfileField,
  type ProfileFormValues,
} from "@/features/account/lib/profile";
import { fieldErrorsOf } from "@/features/auth/schemas/auth.schema";
import { SelectBox } from "@/features/checkout/components/address-form";
import { formatOrderDate } from "@/features/orders/lib/orders";
import { notifySuccess } from "@/lib/notify";
import { formatPhoneForDisplay } from "@/lib/phone";
import type { CustomerProfile, Gender } from "@/types/auth";

type Errors = Partial<Record<ProfileField, string>>;

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-line py-3 first:pt-0 last:border-0 last:pb-0">
      <dt className="text-xs font-semibold tracking-wide text-muted uppercase">{term}</dt>
      <dd className="text-[0.9375rem] font-medium break-words text-ink">{children}</dd>
    </div>
  );
}

const notSet = <span className="font-normal text-subtle">Not added</span>;

/** Name, phone, email and the optional details `PATCH /users/me` accepts; phone is the sign-in identity. */
export function ProfileDetails({ profile }: { profile: CustomerProfile }) {
  const update = useUpdateProfile();
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<ProfileFormValues>(() => profileFormValues(profile));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const editRef = useRef<HTMLButtonElement>(null);

  const open = () => {
    setValues(profileFormValues(profile));
    setErrors({});
    setFormError(undefined);
    setEditing(true);
  };

  const close = () => {
    if (update.isPending) return;
    setEditing(false);
    requestAnimationFrame(() => editRef.current?.focus());
  };

  const set = <K extends ProfileField>(field: K, value: ProfileFormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (update.isPending) return;
    const parsed = profileSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrorsOf<ProfileField>(parsed.error));
      setAnnouncement("Please fix the highlighted fields.");
      return;
    }
    const changes = profileChanges(profile, parsed.data);
    if (Object.keys(changes).length === 0) {
      setAnnouncement("No changes to save.");
      close();
      return;
    }
    setErrors({});
    setFormError(undefined);
    setAnnouncement("Saving your details…");
    update.mutate(changes, {
      onSuccess: () => {
        setAnnouncement("Your details were saved.");
        notifySuccess("Profile updated", "Your details were saved.");
        setEditing(false);
        requestAnimationFrame(() => editRef.current?.focus());
      },
      onError: (error) => {
        const result = profileSaveErrors(error);
        setErrors(result.fields);
        setFormError(result.message);
        setAnnouncement(result.message);
      },
    });
  };

  const text = (field: "fullName" | "email" | "dateOfBirth", label: string, props: Record<string, unknown> = {}) => (
    <Field id={`profile-${field}`} label={label} error={errors[field]}>
      <Input
        id={`profile-${field}`}
        name={field}
        value={values[field]}
        onChange={(event) => set(field, event.target.value)}
        aria-invalid={errors[field] ? true : undefined}
        aria-describedby={describedBy(`profile-${field}`, { error: errors[field] })}
        {...props}
      />
    </Field>
  );

  return (
    <section aria-labelledby="profile-heading" className="flex flex-col gap-5 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <div className="flex items-center justify-between gap-3">
        <h2 id="profile-heading" className="text-lg font-bold tracking-tight text-ink">
          Personal details
        </h2>
        {editing ? null : (
          <Button ref={editRef} variant="ghost" size="sm" onClick={open}>
            <Pencil aria-hidden="true" />
            Edit profile
          </Button>
        )}
      </div>

      {editing ? (
        <form noValidate onSubmit={onSubmit} aria-label="Edit personal details" className="flex animate-fade-in flex-col gap-4">
          {formError ? <Alert tone="danger">{formError}</Alert> : null}
          {text("fullName", "Full name", { autoComplete: "name", maxLength: 120, autoFocus: true })}
          <Field id="profile-phone" label="Mobile number" hint="You sign in with this number, so it can't be changed here.">
            <Input id="profile-phone" value={formatPhoneForDisplay(profile.phoneE164)} readOnly disabled aria-describedby="profile-phone-hint" />
          </Field>
          {text("email", "Email (optional)", { type: "email", autoComplete: "email", inputMode: "email", maxLength: 191, placeholder: "name@example.com" })}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="profile-gender" label="Gender (optional)" error={errors.gender}>
              <SelectBox
                id="profile-gender"
                value={values.gender}
                onChange={(value) => set("gender", value as ProfileFormValues["gender"])}
                invalid={Boolean(errors.gender)}
                describedById={describedBy("profile-gender", { error: errors.gender })}
              >
                <option value="">Not specified</option>
                {(Object.keys(GENDER_LABELS) as Gender[]).map((gender) => (
                  <option key={gender} value={gender}>
                    {GENDER_LABELS[gender]}
                  </option>
                ))}
              </SelectBox>
            </Field>
            {text("dateOfBirth", "Date of birth (optional)", { type: "date", autoComplete: "bday", max: new Date().toISOString().slice(0, 10) })}
          </div>
          <div className="flex flex-wrap gap-3 pt-1">
            <Button type="submit" aria-disabled={update.isPending || undefined} aria-busy={update.isPending || undefined}>
              {update.isPending ? <Spinner /> : null}
              {update.isPending ? "Saving…" : "Save changes"}
            </Button>
            <Button variant="ghost" onClick={close} aria-disabled={update.isPending || undefined}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <dl className="flex flex-col">
          <Detail term="Full name">{profile.fullName}</Detail>
          <Detail term="Mobile number">
            <span className="whitespace-nowrap">{formatPhoneForDisplay(profile.phoneE164)}</span>
          </Detail>
          <Detail term="Email">{profile.email ?? notSet}</Detail>
          <Detail term="Gender">{profile.gender ? GENDER_LABELS[profile.gender] : notSet}</Detail>
          <Detail term="Date of birth">{profile.dateOfBirth ? formatOrderDate(`${profile.dateOfBirth}T00:00:00`) : notSet}</Detail>
        </dl>
      )}
    </section>
  );
}

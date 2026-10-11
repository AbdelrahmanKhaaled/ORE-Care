"use client";

import { ChevronDown } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, describedBy } from "@/components/ui/field";
import { Input, fieldSurface } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { fieldErrorsOf } from "@/features/auth/schemas/auth.schema";
import { useDeliveryAreas, useSaveAddress } from "@/features/checkout/hooks/use-checkout";
import {
  addressFormValues,
  addressSchema,
  toAddressInput,
  type AddressField,
  type AddressFormValues,
} from "@/features/checkout/lib/checkout";
import { DEFAULT_CUSTOMER_NAME } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";
import { errorMessage, isApiError } from "@/types/api-error";
import type { Address } from "@/types/address";

type Errors = Partial<Record<AddressField, string>>;

interface AddressFormProps {
  /** Edits this address; creates a new one when null. */
  address: Address | null;
  onSaved: (address: Address) => void;
  onCancel?: () => void;
  /** `h2` where the form sits directly under the page title. */
  headingLevel?: "h2" | "h3";
}

export function SelectBox({
  id,
  value,
  onChange,
  invalid,
  describedById,
  disabled,
  children,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
  describedById?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn(fieldSurface, "relative flex h-13 items-center")}>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedById}
        onChange={(event) => onChange(event.target.value)}
        className="h-full w-full min-w-0 cursor-pointer appearance-none truncate rounded-field bg-transparent pr-10 pl-4 text-[0.9375rem] text-ink outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 size-4 text-muted" />
    </div>
  );
}

/** Create or edit a delivery address. Rules mirror the backend; its answer is still final. */
export function AddressForm({ address, onSaved, onCancel, headingLevel: Heading = "h3" }: AddressFormProps) {
  const user = useAuthStore((state) => state.user);
  const areas = useDeliveryAreas();
  const save = useSaveAddress();
  const [values, setValues] = useState<AddressFormValues>(() =>
    addressFormValues(address, {
      name: user?.fullName && user.fullName !== DEFAULT_CUSTOMER_NAME ? user.fullName : undefined,
      phone: user?.phoneE164,
    }),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string>();

  const editing = address !== null;
  // Unticking would leave no default at all; another address becomes default by being chosen instead.
  const lockedDefault = address?.isDefault === true;
  const city = areas.data?.find((option) => option.id === values.cityId);

  const set = <K extends AddressField>(field: K, value: AddressFormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value, ...(field === "cityId" ? { areaId: "" } : {}) }));
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const parsed = addressSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrorsOf<AddressField>(parsed.error));
      return;
    }
    setErrors({});
    setFormError(undefined);
    try {
      const saved = await save.mutateAsync({ id: address?.id ?? null, values: toAddressInput(parsed.data) });
      onSaved(saved);
    } catch (error) {
      if (isApiError(error) && error.errors.length > 0) {
        const fieldErrors: Errors = {};
        for (const issue of error.errors) {
          const key = issue.path.split(".").pop() as AddressField | undefined;
          if (key && key in values && !fieldErrors[key]) fieldErrors[key] = issue.message;
        }
        setErrors(fieldErrors);
      }
      setFormError(errorMessage(error, "We couldn't save this address. Please try again."));
    }
  }

  const text = (field: Exclude<AddressField, "isDefault" | "cityId" | "areaId">, label: string, props: Record<string, unknown> = {}) => (
    <Field id={`address-${field}`} label={label} error={errors[field]}>
      <Input
        id={`address-${field}`}
        name={field}
        value={values[field] ?? ""}
        onChange={(event) => set(field, event.target.value)}
        aria-invalid={errors[field] ? true : undefined}
        aria-describedby={describedBy(`address-${field}`, { error: errors[field] })}
        {...props}
      />
    </Field>
  );

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      aria-labelledby="address-form-heading"
      className="flex animate-fade-in flex-col gap-5 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6"
    >
      <Heading id="address-form-heading" className="text-lg font-bold tracking-tight text-ink">
        {editing ? "Edit address" : "Add a new address"}
      </Heading>

      {formError ? <Alert tone="danger">{formError}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {text("recipientName", "Recipient name", { autoComplete: "name", maxLength: 120 })}
        {text("recipientPhone", "Phone", { autoComplete: "tel", inputMode: "tel", placeholder: "010 1234 5678", maxLength: 20 })}

        {areas.isError ? (
          <Alert tone="danger" className="sm:col-span-2">
            <span>We couldn&apos;t load delivery areas. </span>
            <Button variant="link" onClick={() => void areas.refetch()} className="text-sm">
              Try again
            </Button>
          </Alert>
        ) : !areas.data ? (
          <>
            <Skeleton className="h-21 rounded-field" />
            <Skeleton className="h-21 rounded-field" />
          </>
        ) : (
          <>
            <Field id="address-cityId" label="City" error={errors.cityId}>
              <SelectBox
                id="address-cityId"
                value={values.cityId}
                onChange={(value) => set("cityId", value)}
                invalid={Boolean(errors.cityId)}
                describedById={describedBy("address-cityId", { error: errors.cityId })}
              >
                <option value="">Choose a city</option>
                {areas.data.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </SelectBox>
            </Field>
            <Field id="address-areaId" label="Area" error={errors.areaId}>
              <SelectBox
                id="address-areaId"
                value={values.areaId}
                onChange={(value) => set("areaId", value)}
                invalid={Boolean(errors.areaId)}
                describedById={describedBy("address-areaId", { error: errors.areaId })}
                disabled={!city}
              >
                <option value="">{city ? "Choose an area" : "Choose a city first"}</option>
                {city?.areas.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </SelectBox>
            </Field>
          </>
        )}

        {text("street", "Street address", { autoComplete: "address-line1", maxLength: 150, placeholder: "Street 9" })}
        {text("building", "Building", { maxLength: 50, placeholder: "15" })}
        {text("floor", "Floor (optional)", { maxLength: 20 })}
        {text("apartment", "Apartment (optional)", { maxLength: 20 })}
        <div className="sm:col-span-2">{text("landmark", "Landmark (optional)", { maxLength: 255, placeholder: "Near the pharmacy" })}</div>
        {text("label", "Save as", { maxLength: 50, placeholder: "Home, Work…" })}
      </div>

      <Checkbox
        id="address-isDefault"
        checked={values.isDefault || lockedDefault}
        disabled={lockedDefault}
        onChange={(event) => set("isDefault", event.target.checked)}
        label={lockedDefault ? "This is your default address" : "Set as default address"}
        className={lockedDefault ? "cursor-default" : undefined}
      />

      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={save.isPending} disabled={!areas.data}>
          {save.isPending ? "Saving…" : editing ? "Save changes" : "Save address"}
        </Button>
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel} disabled={save.isPending}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

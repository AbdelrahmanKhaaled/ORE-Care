import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";

import { CountryFlag } from "@/components/ui/country-flag";
import { fieldSurface } from "@/components/ui/input";
import { EGYPT_DIAL_CODE, PHONE_COUNTRIES, phoneCountry, type PhoneCountryCode } from "@/lib/phone";
import { cn } from "@/lib/utils";

type NumberInputProps = Omit<ComponentProps<"input">, "type">;

function NumberBox({ className, ...props }: NumberInputProps) {
  return (
    <div className={cn(fieldSurface, "flex h-13 min-w-0 flex-1 items-center px-4")}>
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        size={1}
        className={cn(
          "h-full w-full min-w-0 bg-transparent text-[0.9375rem] tracking-wide text-ink outline-none placeholder:tracking-normal placeholder:text-subtle",
          className,
        )}
        {...props}
      />
    </div>
  );
}

/** The app's split phone field: a country box beside the number. Egypt only, for delivery addresses. */
export function PhoneInput(props: NumberInputProps) {
  return (
    <div className="flex gap-2.5">
      <div
        className={cn(fieldSurface, "flex h-13 shrink-0 items-center gap-2 px-3.5 text-[0.9375rem] font-semibold")}
        aria-hidden="true"
      >
        <CountryFlag code="EG" />
        <span>{EGYPT_DIAL_CODE}</span>
      </div>
      <NumberBox {...props} />
    </div>
  );
}

interface CountryPhoneInputProps extends NumberInputProps {
  country: PhoneCountryCode;
  onCountryChange: (country: PhoneCountryCode) => void;
}

/**
 * Sign-in / sign-up phone field with a country picker (Egypt + GCC). A transparent native
 * `<select>` sits over the flag box, so the picker is keyboard and screen-reader friendly.
 */
export function CountryPhoneInput({ country, onCountryChange, id, placeholder, disabled, ...props }: CountryPhoneInputProps) {
  const selected = phoneCountry(country);
  return (
    <div className="flex gap-2.5">
      <div
        className={cn(
          fieldSurface,
          "relative flex h-13 shrink-0 items-center gap-2 pr-2.5 pl-3.5 text-[0.9375rem] font-semibold",
        )}
      >
        <CountryFlag code={selected.code} />
        <span aria-hidden="true">{selected.dialCode}</span>
        <ChevronDown aria-hidden="true" className="size-4 text-subtle" />
        <select
          id={id ? `${id}-country` : undefined}
          aria-label="Country code"
          value={country}
          disabled={disabled}
          onChange={(event) => onCountryChange(event.target.value as PhoneCountryCode)}
          className="absolute inset-0 cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
        >
          {PHONE_COUNTRIES.map((option) => (
            <option key={option.code} value={option.code}>
              {option.name} ({option.dialCode})
            </option>
          ))}
        </select>
      </div>
      <NumberBox id={id} placeholder={placeholder ?? selected.placeholder} disabled={disabled} {...props} />
    </div>
  );
}

"use client";

import * as React from "react";
import { LanguagesIcon } from "lucide-react";
import { BrandButton } from "@/design-system/components/buttons";
import { APP_LOCALE } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { COPY, type Copy, type Locale } from "./copy";

/**
 * The dashboard has one app language (`APP_LOCALE`). The product intelligence screens can also be used in Arabic, because
 * the people who enter this data work in both languages; the choice is remembered in this browser.
 */
const STORAGE_KEY = "ore-intelligence-language";
const listeners = new Set<() => void>();
/** Used when the browser refuses storage, so the switch still works for the current page. */
let inMemory: Locale | null = null;

function read(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "ar" || stored === "en") return stored;
  } catch {
    // Storage can be blocked by the browser.
  }
  return inMemory ?? APP_LOCALE;
}

export function setIntelligenceLanguage(locale: Locale) {
  inMemory = locale;
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage can be blocked by the browser.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export interface LanguageContext {
  t: Copy;
  locale: Locale;
  dir: "ltr" | "rtl";
  /** The name in the current language, falling back to English when there is no Arabic name yet. */
  nameOf: (item: { nameEn?: string | null; nameAr?: string | null; name?: string } | null | undefined) => string;
  when: (value: string | null | undefined) => string;
}

export function useIntelligenceLanguage(): LanguageContext {
  const locale = React.useSyncExternalStore(subscribe, read, () => APP_LOCALE as Locale);
  return React.useMemo(
    () => ({
      t: COPY[locale],
      locale,
      dir: locale === "ar" ? "rtl" : "ltr",
      nameOf: (item) => (item ? ((locale === "ar" ? item.nameAr : null) ?? item.nameEn ?? item.name ?? "—") : "—"),
      when: (value) =>
        value
          ? new Date(value).toLocaleString(locale === "ar" ? "ar-SA-u-ca-gregory" : "en-GB", { dateStyle: "medium", timeStyle: "short" })
          : "—",
    }),
    [locale]
  );
}

/** Sets language and direction for everything inside it, including dialogs. */
export function LocalizedArea({ className, children }: { className?: string; children: React.ReactNode }) {
  const { locale, dir } = useIntelligenceLanguage();
  return (
    <div lang={locale} dir={dir} className={cn("text-start", className)}>
      {children}
    </div>
  );
}

export function LanguageToggle() {
  const { locale } = useIntelligenceLanguage();
  const other: Locale = locale === "ar" ? "en" : "ar";
  return (
    <BrandButton
      variant="outline"
      size="sm"
      lang={other}
      onClick={() => setIntelligenceLanguage(other)}
      leftIcon={<LanguagesIcon className="size-3.5" aria-hidden="true" />}
    >
      {other === "ar" ? "العربية" : "English"}
    </BrandButton>
  );
}

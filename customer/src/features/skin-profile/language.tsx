"use client";

import { Languages } from "lucide-react";
import { type ReactNode, useMemo, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { SKIN_COPY, type SkinCopy, type SkinLocale } from "@/features/skin-profile/copy";
import { APP_LOCALE } from "@/lib/constants";
import { cn } from "@/lib/utils";

/**
 * The storefront has one language for now (`APP_LOCALE`). The skin pages can also be used in Arabic, because customers
 * need to understand every question about allergies and privacy; the choice is remembered in this browser.
 */
const STORAGE_KEY = "ore-skin-language";
const listeners = new Set<() => void>();
/** Used when the browser refuses storage, so the switch still works for the current page. */
let inMemory: SkinLocale | null = null;

function read(): SkinLocale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "ar" || stored === "en") return stored;
  } catch {
    // Storage can be blocked by the browser.
  }
  return inMemory ?? APP_LOCALE;
}

function setSkinLanguage(locale: SkinLocale) {
  inMemory = null;
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    inMemory = locale;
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

export interface SkinLanguage {
  t: SkinCopy;
  locale: SkinLocale;
  /** Picks the `…En` / `…Ar` text of an API object, falling back to English when there is no Arabic text. */
  text: <K extends string>(item: { [P in `${K}En` | `${K}Ar`]: string | null }, field: K) => string;
  date: (value: string) => string;
}

export function useSkinLanguage(): SkinLanguage {
  const locale = useSyncExternalStore(subscribe, read, () => APP_LOCALE as SkinLocale);
  return useMemo(
    () => ({
      locale,
      t: SKIN_COPY[locale],
      text: (item, field) => {
        const texts = item as Record<string, string | null>;
        return (locale === "ar" && texts[`${field}Ar`]) || texts[`${field}En`] || texts[`${field}Ar`] || "";
      },
      date: (value) => new Intl.DateTimeFormat(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium" }).format(new Date(value)),
    }),
    [locale],
  );
}

/** Sets the reading direction of the skin pages. Portalled content such as dialogs needs its own `dir`. */
export function SkinArea({ children, className }: { children: ReactNode; className?: string }) {
  const { locale } = useSkinLanguage();
  return (
    <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className={cn("container-page flex flex-col gap-6 pt-6 pb-32 text-start sm:gap-8 sm:pt-10 md:pb-20", className)}>
      {children}
    </div>
  );
}

export function SkinLanguageToggle() {
  const { locale } = useSkinLanguage();
  const next = locale === "ar" ? "en" : "ar";
  return (
    <Button variant="outline" size="sm" lang={next} onClick={() => setSkinLanguage(next)}>
      <Languages aria-hidden="true" />
      {next === "ar" ? "العربية" : "English"}
    </Button>
  );
}

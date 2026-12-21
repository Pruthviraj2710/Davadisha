import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { en, type TranslationDictionary, type TranslationKey } from "@/i18n/en";
import { hi } from "@/i18n/hi";
import { mr } from "@/i18n/mr";
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from "@/i18n/types";

const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  en,
  hi,
  mr,
};

export type TranslationVars = Record<string, string | number>;

function readStoredLocale(): SupportedLocale {
  if (typeof window === "undefined") {
    return DEFAULT_LOCALE;
  }
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isSupportedLocale(raw) ? raw : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

function writeStoredLocale(locale: SupportedLocale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage failures in restricted browsing contexts
  }
}

function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, token: string) => {
    const val = vars[token];
    return val !== undefined ? String(val) : "";
  });
}

export function translate(locale: SupportedLocale, key: TranslationKey, vars?: TranslationVars): string {
  const dict = DICTIONARIES[locale];
  const candidate = dict?.[key];
  const raw = typeof candidate === "string" && candidate.length > 0 ? candidate : en[key];
  return interpolate(raw, vars);
}

export function getIntlLocale(locale: SupportedLocale): string {
  const found = SUPPORTED_LOCALES.find((item) => item.code === locale);
  return found?.intlLocale ?? "en-IN";
}

interface LanguageContextValue {
  locale: SupportedLocale;
  intlLocale: string;
  setLocale: (nextLocale: SupportedLocale) => void;
  t: (key: TranslationKey, vars?: TranslationVars) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: SupportedLocale;
}) {
  const [locale, setLocaleState] = useState<SupportedLocale>(() => initialLocale ?? readStoredLocale());

  const setLocale = useCallback((nextLocale: SupportedLocale) => {
    const safeLocale = isSupportedLocale(nextLocale) ? nextLocale : DEFAULT_LOCALE;
    setLocaleState(safeLocale);
    writeStoredLocale(safeLocale);
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const t = useCallback(
    (key: TranslationKey, vars?: TranslationVars) => translate(locale, key, vars),
    [locale]
  );

  const intlLocale = useMemo(() => getIntlLocale(locale), [locale]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      locale,
      intlLocale,
      setLocale,
      t,
    }),
    [locale, intlLocale, setLocale, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    // Safe fallback if a component renders outside LanguageProvider (e.g., isolated tests)
    return {
      locale: DEFAULT_LOCALE,
      intlLocale: "en-IN",
      setLocale: () => {},
      t: (key: TranslationKey, vars?: TranslationVars) => translate(DEFAULT_LOCALE, key, vars),
    };
  }
  return ctx;
}

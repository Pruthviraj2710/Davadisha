import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { en, type TranslationDictionary, type TranslationKey } from "@/i18n/en";
import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from "@/i18n/types";

const loadedDictionaries: Partial<Record<SupportedLocale, TranslationDictionary>> = {
  en,
};

const inFlightDictionaryLoads: Partial<Record<SupportedLocale, Promise<TranslationDictionary>>> = {};

export function loadLocaleDictionary(locale: SupportedLocale): Promise<TranslationDictionary> {
  const existing = loadedDictionaries[locale];
  if (existing) {
    return Promise.resolve(existing);
  }
  const active = inFlightDictionaryLoads[locale];
  if (active) {
    return active;
  }

  let loader: Promise<TranslationDictionary>;
  if (locale === "hi") {
    loader = import("@/i18n/hi").then((mod) => mod.hi);
  } else if (locale === "mr") {
    loader = import("@/i18n/mr").then((mod) => mod.mr);
  } else {
    loadedDictionaries.en = en;
    return Promise.resolve(en);
  }

  const wrapped = loader
    .then((dict) => {
      loadedDictionaries[locale] = dict;
      delete inFlightDictionaryLoads[locale];
      return dict;
    })
    .catch((err) => {
      delete inFlightDictionaryLoads[locale];
      throw err;
    });

  inFlightDictionaryLoads[locale] = wrapped;
  return wrapped;
}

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
  const dict = loadedDictionaries[locale];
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
  const [dictVersion, setDictVersion] = useState(0);

  const ensureLocaleLoaded = useCallback((target: SupportedLocale) => {
    if (loadedDictionaries[target]) return;
    void loadLocaleDictionary(target)
      .then(() => {
        setDictVersion((prev) => prev + 1);
      })
      .catch(() => {
        // Safe fallback to English dictionary when locale chunk fails to fetch
      });
  }, []);

  const setLocale = useCallback(
    (nextLocale: SupportedLocale) => {
      const safeLocale = isSupportedLocale(nextLocale) ? nextLocale : DEFAULT_LOCALE;
      ensureLocaleLoaded(safeLocale);
      setLocaleState(safeLocale);
      writeStoredLocale(safeLocale);
    },
    [ensureLocaleLoaded]
  );

  useEffect(() => {
    ensureLocaleLoaded(locale);
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale, ensureLocaleLoaded]);

  const t = useCallback(
    (key: TranslationKey, vars?: TranslationVars) => translate(locale, key, vars),
    // dictVersion triggers consumer updates once an async dictionary chunk finishes loading
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, dictVersion]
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
    return {
      locale: DEFAULT_LOCALE,
      intlLocale: "en-IN",
      setLocale: () => {},
      t: (key: TranslationKey, vars?: TranslationVars) => translate(DEFAULT_LOCALE, key, vars),
    };
  }
  return ctx;
}

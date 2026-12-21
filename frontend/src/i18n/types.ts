export type SupportedLocale = "en" | "hi" | "mr";

export const DEFAULT_LOCALE: SupportedLocale = "en";

export const LOCALE_STORAGE_KEY = "davadisha.language";

export interface LocaleOption {
  code: SupportedLocale;
  nativeLabel: string;
  englishLabel: string;
  intlLocale: string;
}

export const SUPPORTED_LOCALES: readonly LocaleOption[] = [
  {
    code: "en",
    nativeLabel: "English",
    englishLabel: "English",
    intlLocale: "en-IN",
  },
  {
    code: "hi",
    nativeLabel: "हिन्दी",
    englishLabel: "Hindi",
    intlLocale: "hi-IN-u-nu-latn",
  },
  {
    code: "mr",
    nativeLabel: "मराठी",
    englishLabel: "Marathi",
    intlLocale: "mr-IN-u-nu-latn",
  },
] as const;

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return value === "en" || value === "hi" || value === "mr";
}

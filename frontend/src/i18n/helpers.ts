import type { TranslationKey } from "@/i18n/en";
import type { TranslationVars } from "@/i18n/LanguageContext";
import { API_CONFIG, ApiError } from "@/lib/api";

type Translator = (key: TranslationKey, vars?: TranslationVars) => string;

export function formatLocalizedCurrency(
  value: string | number | null | undefined,
  currency: string | null | undefined,
  intlLocale: string,
  unavailableText: string,
  maximumFractionDigits = 2
): string {
  if (value === null || value === undefined || value === "") {
    return unavailableText;
  }
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return String(value);
  }
  try {
    return new Intl.NumberFormat(intlLocale, {
      style: "currency",
      currency: currency || "INR",
      minimumFractionDigits: 2,
      maximumFractionDigits,
    }).format(numeric);
  } catch {
    return `${currency || "INR"} ${numeric.toFixed(Math.min(2, maximumFractionDigits))}`;
  }
}

export function formatLocalizedDate(
  isoString: string | null | undefined,
  intlLocale: string,
  unavailableText: string
): string {
  if (!isoString) return unavailableText;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return unavailableText;
  try {
    return new Intl.DateTimeFormat(intlLocale, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(parsed);
  } catch {
    return unavailableText;
  }
}

export function formatLocalizedNumber(value: number, intlLocale: string): string {
  try {
    return new Intl.NumberFormat(intlLocale).format(value);
  } catch {
    return value.toLocaleString("en-IN");
  }
}

export function getLocalizedCategoryLabel(category: string, t: Translator): string {
  switch (category) {
    case "jan_aushadhi":
      return t("category.jan_aushadhi");
    case "generic":
      return t("category.generic");
    case "branded":
      return t("category.branded");
    default:
      return category;
  }
}

export function getLocalizedClassificationLabel(classification: string, t: Translator): string {
  switch (classification.trim().toLowerCase()) {
    case "exact_composition_match":
      return t("classification.exact_composition_match");
    case "different_formulation_or_strength":
      return t("classification.different_formulation_or_strength");
    case "therapeutic_alternative":
      return t("classification.therapeutic_alternative");
    default:
      return classification;
  }
}

export function getLocalizedVerificationLabel(
  status: string | null | undefined,
  t: Translator,
  fallbackText: string
): string {
  switch (status) {
    case "verified":
      return t("verification.verified");
    case "pending_review":
      return t("verification.pending_review");
    case "unverified":
      return t("verification.unverified");
    case "deprecated":
      return t("verification.deprecated");
    default:
      return status || fallbackText;
  }
}

export function getLocalizedPopularCategory(
  slug: string,
  fallbackLabel: string,
  fallbackDesc: string,
  t: Translator
): { label: string; description: string } {
  switch (slug) {
    case "paracetamol":
      return {
        label: t("popularCategory.paracetamol.label"),
        description: t("popularCategory.paracetamol.desc"),
      };
    case "metformin":
      return {
        label: t("popularCategory.metformin.label"),
        description: t("popularCategory.metformin.desc"),
      };
    case "atorvastatin":
      return {
        label: t("popularCategory.atorvastatin.label"),
        description: t("popularCategory.atorvastatin.desc"),
      };
    case "pantoprazole":
      return {
        label: t("popularCategory.pantoprazole.label"),
        description: t("popularCategory.pantoprazole.desc"),
      };
    default:
      return {
        label: fallbackLabel,
        description: fallbackDesc,
      };
  }
}

export function getLocalizedApiErrorMessage(error: unknown, t: Translator, fallback?: string): string {
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return t("status.notFoundError");
    }
    if (error.status === 0 || error.message.startsWith("Unable to reach the backend API")) {
      return t("status.apiUnreachable", { baseUrl: API_CONFIG.baseUrl });
    }
    return error.message;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    if (error.message.startsWith("Unable to reach the backend API")) {
      return t("status.apiUnreachable", { baseUrl: API_CONFIG.baseUrl });
    }
    return error.message;
  }
  return fallback ?? t("status.unexpectedError");
}

import type { MatchClassification, MedicineCategory, MedicineIngredientItem } from "@/types/medicine";

export function formatCurrency(
  amount: string | number | null | undefined,
  currency = "INR",
  fractionDigits = 2
): string {
  if (amount === null || amount === undefined || amount === "") {
    return "Unavailable";
  }
  const numeric = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(numeric)) {
    return "Unavailable";
  }
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(numeric);
  } catch {
    return `${currency} ${numeric.toFixed(fractionDigits)}`;
  }
}

export function formatPercentage(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "Unavailable";
  }
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    return "Unavailable";
  }
  return `${numeric.toFixed(2)}%`;
}

export function formatDate(isoString: string | null | undefined): string {
  if (!isoString) {
    return "Date unavailable";
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }
  return new Intl.DateTimeFormat("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export function formatCategoryLabel(category: MedicineCategory | string | null | undefined): string {
  switch (category) {
    case "jan_aushadhi":
      return "Jan Aushadhi (PMBI)";
    case "generic":
      return "Generic";
    case "branded":
      return "Branded";
    default:
      return "Uncategorized";
  }
}

export function formatClassificationLabel(classification: MatchClassification): string {
  switch (classification) {
    case "EXACT_COMPOSITION_MATCH":
      return "Exact Composition Match";
    case "DIFFERENT_FORMULATION_OR_STRENGTH":
      return "Different Formulation or Strength";
    case "THERAPEUTIC_ALTERNATIVE":
      return "Therapeutic Alternative (Review Required)";
    case "INSUFFICIENT_DATA":
      return "Insufficient Composition Data";
    default:
      return "Not Equivalent";
  }
}

export function formatCompositionLine(
  ingredients?: MedicineIngredientItem[],
  fallbackSummary?: string | null
): string {
  if (ingredients && ingredients.length > 0) {
    return ingredients
      .map((item) => {
        const strength =
          item.raw_strength_text ??
          (item.ingredient_strength !== null && item.ingredient_strength !== undefined
            ? `${item.ingredient_strength}${item.strength_unit ?? ""}`
            : null);
        return strength ? `${item.ingredient_name} (${strength})` : item.ingredient_name;
      })
      .join(" + ");
  }
  return fallbackSummary?.trim() || "Composition unavailable";
}

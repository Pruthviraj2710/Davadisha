import { CheckCircle2, Info, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useLanguage } from "@/i18n";
import { getLocalizedCategoryLabel, getLocalizedClassificationLabel } from "@/i18n/helpers";
import type { MatchClassification, MedicineCategory } from "@/types/medicine";

export function CategoryBadge({ category }: { category: MedicineCategory | string | null | undefined }) {
  const { t } = useLanguage();
  const label = getLocalizedCategoryLabel(category ?? "branded", t);

  if (category === "jan_aushadhi") {
    return (
      <Badge variant="emerald">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </Badge>
    );
  }
  if (category === "generic") {
    return <Badge variant="blue">{label}</Badge>;
  }
  return <Badge variant="slate">{label}</Badge>;
}

export function MatchClassificationBadge({ classification }: { classification: MatchClassification }) {
  const { t } = useLanguage();
  const label = getLocalizedClassificationLabel(classification, t);

  if (classification === "EXACT_COMPOSITION_MATCH") {
    return (
      <Badge variant="emerald">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </Badge>
    );
  }
  if (classification === "DIFFERENT_FORMULATION_OR_STRENGTH") {
    return (
      <Badge variant="amber">
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </Badge>
    );
  }
  if (classification === "THERAPEUTIC_ALTERNATIVE") {
    return (
      <Badge variant="red">
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
      </Badge>
    );
  }
  return <Badge variant="slate">{label}</Badge>;
}

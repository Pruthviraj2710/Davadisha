import { CheckCircle2, Info, ShieldAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatCategoryLabel, formatClassificationLabel } from "@/lib/format";
import type { MatchClassification, MedicineCategory } from "@/types/medicine";

export function CategoryBadge({ category }: { category: MedicineCategory | string | null | undefined }) {
  if (category === "jan_aushadhi") {
    return (
      <Badge variant="emerald">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{formatCategoryLabel(category)}</span>
      </Badge>
    );
  }
  if (category === "generic") {
    return <Badge variant="blue">{formatCategoryLabel(category)}</Badge>;
  }
  return <Badge variant="slate">{formatCategoryLabel(category)}</Badge>;
}

export function MatchClassificationBadge({ classification }: { classification: MatchClassification }) {
  if (classification === "EXACT_COMPOSITION_MATCH") {
    return (
      <Badge variant="emerald">
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{formatClassificationLabel(classification)}</span>
      </Badge>
    );
  }
  if (classification === "DIFFERENT_FORMULATION_OR_STRENGTH") {
    return (
      <Badge variant="amber">
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{formatClassificationLabel(classification)}</span>
      </Badge>
    );
  }
  if (classification === "THERAPEUTIC_ALTERNATIVE") {
    return (
      <Badge variant="red">
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{formatClassificationLabel(classification)}</span>
      </Badge>
    );
  }
  return <Badge variant="slate">{formatClassificationLabel(classification)}</Badge>;
}

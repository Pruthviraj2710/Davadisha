from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
from enum import Enum
import re
from typing import Iterable

from sqlalchemy import case, func, literal, or_, select, union_all
from sqlalchemy.orm import Session, defer, joinedload, noload

from app.models.medicine import Ingredient, Medicine, MedicineIngredient
from app.utils.normalization import (
    infer_route_from_dosage_form,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_strength,
    normalize_text,
    parse_strength_string,
)


class MatchClassification(str, Enum):
    """Deterministic equivalence classification without LLM or price-based ranking."""

    EXACT_COMPOSITION_MATCH = "EXACT_COMPOSITION_MATCH"
    DIFFERENT_FORMULATION_OR_STRENGTH = "DIFFERENT_FORMULATION_OR_STRENGTH"
    THERAPEUTIC_ALTERNATIVE = "THERAPEUTIC_ALTERNATIVE"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
    NO_MATCH = "NO_MATCH"


CLASSIFICATION_ORDER: dict[MatchClassification, int] = {
    MatchClassification.EXACT_COMPOSITION_MATCH: 0,
    MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH: 1,
    MatchClassification.THERAPEUTIC_ALTERNATIVE: 2,
    MatchClassification.INSUFFICIENT_DATA: 3,
    MatchClassification.NO_MATCH: 4,
}

# Fallback pharmacological class map used only when ingredients.therapeutic_class is NULL.
# Every alternative matched via this map is strictly marked THERAPEUTIC_ALTERNATIVE with professional review required.
FALLBACK_THERAPEUTIC_CLASS_MAP: dict[str, str] = {
    # Proton Pump Inhibitors
    "pantoprazole": "Proton Pump Inhibitor (PPI)",
    "omeprazole": "Proton Pump Inhibitor (PPI)",
    "rabeprazole": "Proton Pump Inhibitor (PPI)",
    "esomeprazole": "Proton Pump Inhibitor (PPI)",
    "lansoprazole": "Proton Pump Inhibitor (PPI)",
    # Statins
    "atorvastatin": "HMG-CoA Reductase Inhibitor (Statin)",
    "rosuvastatin": "HMG-CoA Reductase Inhibitor (Statin)",
    "simvastatin": "HMG-CoA Reductase Inhibitor (Statin)",
    "pravastatin": "HMG-CoA Reductase Inhibitor (Statin)",
    # Angiotensin II Receptor Blockers (ARBs)
    "telmisartan": "Angiotensin II Receptor Blocker (ARB)",
    "losartan": "Angiotensin II Receptor Blocker (ARB)",
    "olmesartan": "Angiotensin II Receptor Blocker (ARB)",
    "valsartan": "Angiotensin II Receptor Blocker (ARB)",
    "irbesartan": "Angiotensin II Receptor Blocker (ARB)",
    # Second-generation Antihistamines
    "cetirizine": "Second-Generation Antihistamine",
    "levocetirizine": "Second-Generation Antihistamine",
    "fexofenadine": "Second-Generation Antihistamine",
    "loratadine": "Second-Generation Antihistamine",
    "desloratadine": "Second-Generation Antihistamine",
    # NSAIDs
    "ibuprofen": "NSAID",
    "diclofenac": "NSAID",
    "aceclofenac": "NSAID",
    "naproxen": "NSAID",
    # Macrolides
    "azithromycin": "Macrolide Antibiotic",
    "clarithromycin": "Macrolide Antibiotic",
    "erythromycin": "Macrolide Antibiotic",
    # Fluoroquinolones
    "ciprofloxacin": "Fluoroquinolone Antibiotic",
    "ofloxacin": "Fluoroquinolone Antibiotic",
    "levofloxacin": "Fluoroquinolone Antibiotic",
    "moxifloxacin": "Fluoroquinolone Antibiotic",
}

RELEASE_TOKEN_RE = re.compile(
    r"\b(sr|er|xr|cr|pr|mr|dt|md|sustained\s+release|extended\s+release|controlled\s+release|prolonged\s+release|modified\s+release|enteric\s+coated|gastro[- ]resistant|dispersible|orodispersible|chewable|effervescent)\b",
    re.IGNORECASE,
)

RELEASE_PROFILE_MAP: dict[str, tuple[str, str]] = {
    "tablet": ("tablet", "immediate"),
    "tablet sr": ("tablet", "sustained_release"),
    "tablet er": ("tablet", "extended_release"),
    "tablet cr": ("tablet", "controlled_release"),
    "tablet pr": ("tablet", "prolonged_release"),
    "tablet mr": ("tablet", "modified_release"),
    "tablet ec": ("tablet", "enteric_coated"),
    "tablet dt": ("tablet", "dispersible"),
    "tablet md": ("tablet", "orodispersible"),
    "chewable tablet": ("tablet", "chewable"),
    "effervescent tablet": ("tablet", "effervescent"),
    "capsule": ("capsule", "immediate"),
    "capsule sr": ("capsule", "sustained_release"),
    "capsule er": ("capsule", "extended_release"),
    "capsule pr": ("capsule", "prolonged_release"),
    "capsule ec": ("capsule", "enteric_coated"),
    "softgel capsule": ("capsule", "softgel"),
}


@dataclass(frozen=True)
class NormalizedIngredientSpec:
    ingredient_id: int | None
    raw_name: str
    normalized_name: str
    strength_value: Decimal | None
    strength_unit: str | None
    raw_strength_text: str | None
    normalized_strength: Decimal | None
    normalized_unit: str | None
    therapeutic_class: str | None

    @property
    def has_complete_strength(self) -> bool:
        return self.normalized_strength is not None and bool(self.normalized_unit)

    def format_strength(self) -> str:
        if self.raw_strength_text:
            return self.raw_strength_text
        if self.strength_value is not None and self.strength_unit:
            val_str = format(self.strength_value.normalize(), "f")
            if "." in val_str:
                val_str = val_str.rstrip("0").rstrip(".")
            return f"{val_str}{self.strength_unit}"
        return "unknown strength"


@dataclass(frozen=True)
class FormulationProfile:
    dosage_form: str | None
    base_dosage_form: str | None
    release_characteristic: str | None
    route: str | None


@dataclass(frozen=True)
class IngredientComparison:
    ingredient_name: str
    normalized_name: str
    reference_strength: str | None
    candidate_strength: str | None
    status: str
    reason: str


@dataclass
class EquivalenceMatch:
    candidate_id: int
    brand_name: str
    slug: str
    category: str
    manufacturer_name: str | None
    dosage_form: str | None
    strength: str | None
    route: str | None
    pack_size: Decimal | None
    pack_unit: str | None
    pack_label: str | None
    pack_size_differs: bool
    pack_size_note: str | None
    is_discontinued: bool
    classification: MatchClassification
    professional_review_required: bool
    has_complete_composition: bool
    matching_reasons: list[str] = field(default_factory=list)
    mismatches: list[str] = field(default_factory=list)
    ingredient_comparisons: list[IngredientComparison] = field(default_factory=list)


@dataclass
class EquivalenceSearchResult:
    reference_medicine_id: int
    reference_brand_name: str
    reference_dosage_form: str | None
    reference_route: str | None
    reference_strength: str | None
    reference_pack_size: Decimal | None
    reference_pack_unit: str | None
    reference_pack_label: str | None
    has_complete_composition: bool
    warnings: list[str] = field(default_factory=list)
    exact_matches: list[EquivalenceMatch] = field(default_factory=list)
    different_formulation_or_strength: list[EquivalenceMatch] = field(default_factory=list)
    therapeutic_alternatives: list[EquivalenceMatch] = field(default_factory=list)
    matches: list[EquivalenceMatch] = field(default_factory=list)
    has_more_exact: bool = False
    has_more_different_formulation: bool = False
    has_more_therapeutic_alternatives: bool = False
    candidate_models: dict[int, Medicine] = field(default_factory=dict, repr=False)


def _format_decimal(value: Decimal) -> str:
    text_val = format(value.normalize(), "f")
    if "." in text_val:
        text_val = text_val.rstrip("0").rstrip(".")
    return text_val


def _extract_formulation_profile(medicine: Medicine) -> FormulationProfile:
    norm_df = normalize_dosage_form(medicine.dosage_form)

    # Refine plain Tablet/Capsule if brand_name carries an explicit release-profile token
    if norm_df in {"Tablet", "Capsule"} and medicine.brand_name:
        token_match = RELEASE_TOKEN_RE.search(medicine.brand_name)
        if token_match:
            refined = normalize_dosage_form(f"{norm_df} {token_match.group(1)}")
            if refined:
                norm_df = refined

    if not norm_df:
        raw_route = normalize_text(medicine.route) or None
        return FormulationProfile(
            dosage_form=None,
            base_dosage_form=None,
            release_characteristic=None,
            route=raw_route,
        )

    df_key = norm_df.lower()
    if df_key in RELEASE_PROFILE_MAP:
        base_form, release_profile = RELEASE_PROFILE_MAP[df_key]
    else:
        base_form = df_key
        release_profile = "standard"

    inferred_route = medicine.route or infer_route_from_dosage_form(norm_df)
    norm_route = normalize_text(inferred_route) or None

    return FormulationProfile(
        dosage_form=norm_df,
        base_dosage_form=base_form,
        release_characteristic=release_profile,
        route=norm_route,
    )


def _extract_ingredient_specs(medicine: Medicine) -> tuple[dict[str, NormalizedIngredientSpec], list[str]]:
    """Normalize all active ingredients and strengths for a medicine."""
    specs: dict[str, NormalizedIngredientSpec] = {}
    uncertainties: list[str] = []

    links = sorted(
        medicine.ingredients or [],
        key=lambda link: (link.display_order or 0, link.id or 0),
    )
    for link in links:
        ing_obj = link.ingredient
        raw_name = ing_obj.ingredient_name if ing_obj is not None else ""
        norm_name = normalize_ingredient_name(ing_obj.normalized_name if ing_obj and ing_obj.normalized_name else raw_name)
        if not norm_name:
            uncertainties.append("Medicine contains an ingredient link with an empty or unrecognized name.")
            continue

        s_val = link.ingredient_strength
        s_unit = link.strength_unit
        if (s_val is None or not s_unit) and link.raw_strength_text:
            parsed_val, parsed_unit = parse_strength_string(link.raw_strength_text)
            if parsed_val is not None and parsed_unit:
                s_val = parsed_val
                s_unit = parsed_unit

        norm_val, norm_unit = normalize_strength(s_val, s_unit)
        t_class = (
            normalize_text(ing_obj.therapeutic_class)
            if ing_obj is not None and ing_obj.therapeutic_class
            else FALLBACK_THERAPEUTIC_CLASS_MAP.get(norm_name)
        )

        spec = NormalizedIngredientSpec(
            ingredient_id=link.ingredient_id,
            raw_name=raw_name or norm_name.title(),
            normalized_name=norm_name,
            strength_value=s_val,
            strength_unit=s_unit,
            raw_strength_text=link.raw_strength_text,
            normalized_strength=norm_val,
            normalized_unit=norm_unit,
            therapeutic_class=t_class,
        )
        if norm_name in specs:
            existing = specs[norm_name]
            if existing.has_complete_strength and spec.has_complete_strength and existing.normalized_unit == spec.normalized_unit:
                combined_strength = existing.normalized_strength + spec.normalized_strength  # type: ignore[operator]
                spec = NormalizedIngredientSpec(
                    ingredient_id=existing.ingredient_id,
                    raw_name=existing.raw_name,
                    normalized_name=norm_name,
                    strength_value=combined_strength,
                    strength_unit=existing.normalized_unit,
                    raw_strength_text=f"{existing.format_strength()} + {spec.format_strength()}",
                    normalized_strength=combined_strength,
                    normalized_unit=existing.normalized_unit,
                    therapeutic_class=existing.therapeutic_class or spec.therapeutic_class,
                )
            else:
                uncertainties.append(f"Duplicate ingredient '{norm_name}' has incompatible or missing strength units.")
        specs[norm_name] = spec

    return specs, uncertainties


def _normalize_pack_unit(unit: str | None) -> str | None:
    if not unit:
        return None
    u = normalize_text(unit).rstrip(".")
    aliases = {
        "tablets": "tablet",
        "tab": "tablet",
        "tabs": "tablet",
        "capsules": "capsule",
        "cap": "capsule",
        "caps": "capsule",
        "gms": "g",
        "gm": "g",
        "gram": "g",
        "grams": "g",
        "units": "unit",
        "injections": "injection",
        "sachets": "sachet",
        "respules": "respule",
        "lozenges": "lozenge",
    }
    return aliases.get(u, u)


def _compare_pack_sizes(reference: Medicine, candidate: Medicine) -> tuple[bool, str | None]:
    """Compare pack sizes separately from pharmaceutical equivalence."""
    ref_size = reference.pack_size
    cand_size = candidate.pack_size
    ref_unit = _normalize_pack_unit(reference.pack_unit)
    cand_unit = _normalize_pack_unit(candidate.pack_unit)

    if ref_size is None or cand_size is None:
        return False, "Pack size unavailable for one or both medicines (evaluated separately from composition)."
    if ref_unit and cand_unit and ref_unit != cand_unit:
        return True, (
            f"Pack unit/size differs ({reference.pack_label or f'{_format_decimal(ref_size)} {ref_unit}'} "
            f"vs {candidate.pack_label or f'{_format_decimal(cand_size)} {cand_unit}'}); "
            "evaluated separately from composition."
        )
    if ref_size != cand_size:
        return True, (
            f"Pack size differs ({_format_decimal(ref_size)} vs {_format_decimal(cand_size)} "
            f"{cand_unit or ref_unit or 'units'}); evaluated separately from composition."
        )
    return False, None


def _compare_unit_compatibility(unit_a: str | None, unit_b: str | None) -> bool:
    if not unit_a or not unit_b:
        return False
    return unit_a == unit_b


def compare_medicines(reference: Medicine, candidate: Medicine) -> EquivalenceMatch:
    """
    Compare two Medicine records deterministically using normalized ingredients,
    compatible strengths/units, dosage form, route, and release characteristics.
    """
    ref_specs, ref_uncertainties = _extract_ingredient_specs(reference)
    cand_specs, cand_uncertainties = _extract_ingredient_specs(candidate)
    ref_form = _extract_formulation_profile(reference)
    cand_form = _extract_formulation_profile(candidate)

    matching_reasons: list[str] = []
    mismatches: list[str] = []
    comparisons: list[IngredientComparison] = []

    mfg_name = candidate.manufacturer.name if candidate.manufacturer is not None else None
    pack_size_differs, pack_size_note = _compare_pack_sizes(reference, candidate)

    def _build_result(
        classification: MatchClassification,
        has_complete: bool,
        review_required: bool,
    ) -> EquivalenceMatch:
        return EquivalenceMatch(
            candidate_id=candidate.id,
            brand_name=candidate.brand_name,
            slug=candidate.slug,
            category=candidate.category,
            manufacturer_name=mfg_name,
            dosage_form=cand_form.dosage_form or candidate.dosage_form,
            strength=candidate.strength,
            route=cand_form.route or candidate.route,
            pack_size=candidate.pack_size,
            pack_unit=candidate.pack_unit,
            pack_label=candidate.pack_label,
            pack_size_differs=pack_size_differs,
            pack_size_note=pack_size_note,
            is_discontinued=bool(candidate.is_discontinued),
            classification=classification,
            professional_review_required=review_required,
            has_complete_composition=has_complete,
            matching_reasons=matching_reasons,
            mismatches=mismatches,
            ingredient_comparisons=comparisons,
        )

    if not ref_specs:
        mismatches.append(
            "Reference medicine has no active ingredient composition data (insufficient evidence for matching)."
        )
        return _build_result(MatchClassification.INSUFFICIENT_DATA, has_complete=False, review_required=True)

    if not cand_specs:
        mismatches.append(
            "Candidate medicine has no active ingredient composition data (insufficient evidence for matching)."
        )
        return _build_result(MatchClassification.INSUFFICIENT_DATA, has_complete=False, review_required=True)

    ref_names = set(ref_specs.keys())
    cand_names = set(cand_specs.keys())
    shared_names = sorted(ref_names & cand_names)
    missing_in_cand = sorted(ref_names - cand_names)
    extra_in_cand = sorted(cand_names - ref_names)

    all_strengths_exact = True
    has_missing_strength = bool(ref_uncertainties or cand_uncertainties)
    mismatches.extend(ref_uncertainties)
    mismatches.extend(cand_uncertainties)

    for name in shared_names:
        r_spec = ref_specs[name]
        c_spec = cand_specs[name]

        if not r_spec.has_complete_strength or not c_spec.has_complete_strength:
            all_strengths_exact = False
            has_missing_strength = True
            missing_side = []
            if not r_spec.has_complete_strength:
                missing_side.append("reference")
            if not c_spec.has_complete_strength:
                missing_side.append("candidate")
            reason = (
                f"Ingredient '{r_spec.raw_name}' is missing numeric strength/unit on {' and '.join(missing_side)} "
                "(insufficient evidence for exact strength match)."
            )
            mismatches.append(reason)
            comparisons.append(
                IngredientComparison(
                    ingredient_name=r_spec.raw_name,
                    normalized_name=name,
                    reference_strength=r_spec.format_strength(),
                    candidate_strength=c_spec.format_strength(),
                    status="missing_strength",
                    reason=reason,
                )
            )
            continue

        if not _compare_unit_compatibility(r_spec.normalized_unit, c_spec.normalized_unit):
            all_strengths_exact = False
            reason = (
                f"Incompatible strength units for '{r_spec.raw_name}': "
                f"{r_spec.format_strength()} vs {c_spec.format_strength()}."
            )
            mismatches.append(reason)
            comparisons.append(
                IngredientComparison(
                    ingredient_name=r_spec.raw_name,
                    normalized_name=name,
                    reference_strength=r_spec.format_strength(),
                    candidate_strength=c_spec.format_strength(),
                    status="unit_mismatch",
                    reason=reason,
                )
            )
            continue

        if r_spec.normalized_strength == c_spec.normalized_strength:
            norm_str = f"{_format_decimal(r_spec.normalized_strength)} {r_spec.normalized_unit}"  # type: ignore[arg-type]
            reason = f"Active ingredient '{r_spec.raw_name}' matches at equivalent strength ({norm_str})."
            matching_reasons.append(reason)
            comparisons.append(
                IngredientComparison(
                    ingredient_name=r_spec.raw_name,
                    normalized_name=name,
                    reference_strength=r_spec.format_strength(),
                    candidate_strength=c_spec.format_strength(),
                    status="exact_match",
                    reason=reason,
                )
            )
        else:
            all_strengths_exact = False
            reason = (
                f"Strength mismatch for '{r_spec.raw_name}': "
                f"{r_spec.format_strength()} vs {c_spec.format_strength()}."
            )
            mismatches.append(reason)
            comparisons.append(
                IngredientComparison(
                    ingredient_name=r_spec.raw_name,
                    normalized_name=name,
                    reference_strength=r_spec.format_strength(),
                    candidate_strength=c_spec.format_strength(),
                    status="strength_mismatch",
                    reason=reason,
                )
            )

    for name in missing_in_cand:
        r_spec = ref_specs[name]
        reason = f"Reference ingredient '{r_spec.raw_name}' ({r_spec.format_strength()}) is absent in candidate."
        mismatches.append(reason)
        comparisons.append(
            IngredientComparison(
                ingredient_name=r_spec.raw_name,
                normalized_name=name,
                reference_strength=r_spec.format_strength(),
                candidate_strength=None,
                status="missing_in_candidate",
                reason=reason,
            )
        )

    for name in extra_in_cand:
        c_spec = cand_specs[name]
        reason = f"Candidate contains additional active ingredient '{c_spec.raw_name}' ({c_spec.format_strength()})."
        mismatches.append(reason)
        comparisons.append(
            IngredientComparison(
                ingredient_name=c_spec.raw_name,
                normalized_name=name,
                reference_strength=None,
                candidate_strength=c_spec.format_strength(),
                status="extra_in_candidate",
                reason=reason,
            )
        )

    # Formulation, route, and release characteristic checks
    formulation_missing = False
    dosage_form_exact = True
    release_exact = True
    route_exact = True

    if not ref_form.dosage_form or not cand_form.dosage_form:
        formulation_missing = True
        dosage_form_exact = False
        release_exact = False
        mismatches.append(
            f"Dosage form data incomplete ({ref_form.dosage_form or 'unknown'} vs {cand_form.dosage_form or 'unknown'}); "
            "insufficient evidence for exact formulation match."
        )
    else:
        if ref_form.base_dosage_form != cand_form.base_dosage_form:
            dosage_form_exact = False
            mismatches.append(
                f"Dosage form mismatch: {ref_form.dosage_form} vs {cand_form.dosage_form}."
            )
        elif ref_form.release_characteristic != cand_form.release_characteristic:
            release_exact = False
            mismatches.append(
                f"Release characteristic mismatch: {ref_form.dosage_form} ({ref_form.release_characteristic}) "
                f"vs {cand_form.dosage_form} ({cand_form.release_characteristic})."
            )
        else:
            matching_reasons.append(
                f"Dosage form and release profile match ({ref_form.dosage_form}, {ref_form.release_characteristic})."
            )

    if not ref_form.route or not cand_form.route:
        formulation_missing = True
        route_exact = False
        mismatches.append(
            f"Administration route incomplete ({ref_form.route or 'unknown'} vs {cand_form.route or 'unknown'}); "
            "insufficient evidence for exact route match."
        )
    elif ref_form.route != cand_form.route:
        route_exact = False
        mismatches.append(
            f"Administration route mismatch: {ref_form.route.title()} vs {cand_form.route.title()}."
        )
    else:
        matching_reasons.append(f"Administration route matches ({ref_form.route.title()}).")

    has_complete_composition = not has_missing_strength and not formulation_missing
    same_ingredient_set = ref_names == cand_names

    if same_ingredient_set:
        if len(ref_names) > 1:
            matching_reasons.insert(0, f"All {len(ref_names)} combination active ingredients match.")
        if (
            has_complete_composition
            and all_strengths_exact
            and dosage_form_exact
            and release_exact
            and route_exact
        ):
            return _build_result(
                MatchClassification.EXACT_COMPOSITION_MATCH,
                has_complete=True,
                review_required=False,
            )
        return _build_result(
            MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH,
            has_complete=has_complete_composition,
            review_required=True,
        )

    # Ingredient sets differ -> check partial overlap or shared therapeutic class
    ref_classes = {spec.therapeutic_class for spec in ref_specs.values() if spec.therapeutic_class}
    cand_classes = {spec.therapeutic_class for spec in cand_specs.values() if spec.therapeutic_class}
    shared_classes = sorted(ref_classes & cand_classes)

    if shared_names or shared_classes:
        if shared_classes and not shared_names:
            matching_reasons.append(
                f"Shares therapeutic class ({', '.join(c.title() for c in shared_classes)})."
            )
        mismatches.append(
            "Professional review required: active ingredient composition differs from reference medicine."
        )
        return _build_result(
            MatchClassification.THERAPEUTIC_ALTERNATIVE,
            has_complete=has_complete_composition,
            review_required=True,
        )

    mismatches.append("No matching active ingredients or therapeutic class.")
    return _build_result(
        MatchClassification.NO_MATCH,
        has_complete=has_complete_composition,
        review_required=True,
    )


class MedicineEquivalenceMatcher:
    """Queries PostgreSQL medicine & ingredient records and classifies deterministic equivalents."""

    def __init__(self, db: Session):
        self.db = db

    @staticmethod
    def _medicine_load_options(*, include_prices: bool = False) -> list:
        options = [
            defer(Medicine.search_vector),
            defer(Medicine.import_fingerprint),
            joinedload(Medicine.manufacturer),
            joinedload(Medicine.ingredients)
            .joinedload(MedicineIngredient.ingredient)
            .defer(Ingredient.description),
        ]
        if include_prices:
            options.append(joinedload(Medicine.prices))
        else:
            options.append(noload(Medicine.prices))
        return options

    def _load_medicine(self, medicine_id: int) -> Medicine:
        stmt = (
            select(Medicine)
            .options(*self._medicine_load_options(include_prices=False))
            .where(Medicine.id == medicine_id)
        )
        med = self.db.execute(stmt).unique().scalar_one_or_none()
        if med is None:
            raise ValueError(f"Medicine with id={medicine_id} was not found.")
        return med

    def _resolve_matching_ingredient_ids(self, normalized_names: Iterable[str]) -> dict[str, list[int]]:
        """Map each normalized ingredient name to matching DB ingredient IDs via indexed lookup."""
        target_names = set(normalized_names)
        if not target_names:
            return {}

        rows = self.db.execute(
            select(Ingredient.id, Ingredient.ingredient_name, Ingredient.normalized_name).where(
                Ingredient.normalized_name.in_(target_names)
            )
        ).all()
        mapping: dict[str, list[int]] = {name: [] for name in target_names}
        for ing_id, ing_name, db_norm in rows:
            canonical = normalize_ingredient_name(db_norm or ing_name)
            if canonical in mapping:
                mapping[canonical].append(ing_id)
        return mapping

    @staticmethod
    def _build_exact_attribute_filters(reference: Medicine, ref_form: FormulationProfile) -> list:
        """Build database-level filters for dosage form, route, release profile, and strength."""
        filters: list = []
        if ref_form.base_dosage_form:
            filters.append(
                or_(
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains(ref_form.base_dosage_form),
                    Medicine.dosage_form.is_(None),
                )
            )
        if ref_form.route:
            filters.append(
                or_(
                    func.lower(Medicine.route) == ref_form.route,
                    Medicine.route.is_(None),
                )
            )
        if reference.strength:
            compact_strength = re.sub(r"\s+", "", reference.strength.lower())
            if compact_strength:
                filters.append(
                    or_(
                        func.replace(func.lower(func.coalesce(Medicine.strength, "")), " ", "") == compact_strength,
                        Medicine.strength.is_(None),
                    )
                )
        release = ref_form.release_characteristic
        if release == "sustained_release":
            filters.append(
                or_(
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains("sustained"),
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains("sr"),
                    Medicine.brand_name.ilike("% sr%"),
                )
            )
        elif release == "extended_release":
            filters.append(
                or_(
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains("extended"),
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains("er"),
                    Medicine.brand_name.ilike("% er%"),
                    Medicine.brand_name.ilike("% xr%"),
                )
            )
        elif release == "controlled_release":
            filters.append(
                or_(
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains("controlled"),
                    func.lower(func.coalesce(Medicine.dosage_form, "")).contains("cr"),
                    Medicine.brand_name.ilike("% cr%"),
                )
            )
        elif release == "immediate":
            lower_df = func.lower(func.coalesce(Medicine.dosage_form, ""))
            filters.extend(
                [
                    ~lower_df.contains("sustained"),
                    ~lower_df.contains("extended"),
                    ~lower_df.contains("controlled"),
                    ~lower_df.contains("prolonged"),
                    ~lower_df.contains("modified release"),
                ]
            )
        return filters

    def _build_same_ingredient_base_stmt(
        self,
        reference_id: int,
        ing_groups: list[list[int]],
        all_valid_ids: list[int],
        include_discontinued: bool,
    ):
        has_extra_ingredient = (
            select(MedicineIngredient.id)
            .where(
                MedicineIngredient.medicine_id == Medicine.id,
                ~MedicineIngredient.ingredient_id.in_(all_valid_ids),
            )
            .exists()
        )
        ing_predicates = [
            select(MedicineIngredient.id)
            .where(
                MedicineIngredient.medicine_id == Medicine.id,
                MedicineIngredient.ingredient_id.in_(group),
            )
            .exists()
            for group in ing_groups
        ]
        stmt = select(Medicine.id.label("med_id")).where(
            *ing_predicates,
            Medicine.id != reference_id,
            ~has_extra_ingredient,
        )
        if not include_discontinued:
            stmt = stmt.where(Medicine.is_discontinued.is_(False))
        return stmt

    def _build_alternative_filter(self, ref_specs: dict[str, NormalizedIngredientSpec]):
        ref_ing_ids = [s.ingredient_id for s in ref_specs.values() if s.ingredient_id is not None]
        ref_classes = {s.therapeutic_class for s in ref_specs.values() if s.therapeutic_class}

        if ref_classes:
            fallback_names = [
                ing_name
                for ing_name, cls in FALLBACK_THERAPEUTIC_CLASS_MAP.items()
                if cls in ref_classes
            ]
            ing_condition = Ingredient.therapeutic_class.in_(ref_classes)
            if fallback_names:
                ing_condition = ing_condition | Ingredient.normalized_name.in_(fallback_names)
            if ref_ing_ids:
                ing_condition = ing_condition | Ingredient.id.in_(ref_ing_ids)
            return MedicineIngredient.ingredient_id.in_(select(Ingredient.id).where(ing_condition))
        if ref_ing_ids:
            return MedicineIngredient.ingredient_id.in_(ref_ing_ids)
        return None

    def _fetch_and_load_candidates_cte(
        self,
        *,
        reference: Medicine,
        ref_form: FormulationProfile,
        ing_groups: list[list[int]],
        ref_specs: dict[str, NormalizedIngredientSpec],
        include_discontinued: bool,
        exact_limit: int,
        different_limit: int,
        alternative_limit: int,
        include_prices: bool = False,
    ) -> tuple[list[Medicine], bool]:
        """Select exact, formulation-variant, and therapeutic-alternative candidates and hydrate in one SQL CTE query."""
        category_rank = case(
            (Medicine.category == "jan_aushadhi", 0),
            (Medicine.category == "generic", 1),
            else_=2,
        )
        has_valid_ing_groups = bool(ing_groups) and all(bool(g) for g in ing_groups)
        all_valid_ids = [ing_id for group in ing_groups for ing_id in group] if has_valid_ing_groups else []

        exact_branches = []
        hash_cte = None
        if reference.composition_hash and exact_limit > 0:
            hash_stmt = select(Medicine.id.label("med_id")).where(
                Medicine.composition_hash == reference.composition_hash,
                Medicine.id != reference.id,
            )
            if not include_discontinued:
                hash_stmt = hash_stmt.where(Medicine.is_discontinued.is_(False))
            hash_stmt = hash_stmt.order_by(category_rank, Medicine.brand_name.asc(), Medicine.id.asc()).limit(
                exact_limit
            )
            hash_cte = hash_stmt.cte("hash_exact_ids")
            exact_branches.append(select(hash_cte.c.med_id, literal("exact").label("source_group")))

        if has_valid_ing_groups and exact_limit > 0:
            fb_stmt = self._build_same_ingredient_base_stmt(
                reference_id=reference.id,
                ing_groups=ing_groups,
                all_valid_ids=all_valid_ids,
                include_discontinued=include_discontinued,
            )
            for attr_filter in self._build_exact_attribute_filters(reference, ref_form):
                fb_stmt = fb_stmt.where(attr_filter)
            if hash_cte is not None:
                hash_count = select(func.count()).select_from(hash_cte).scalar_subquery()
                fb_stmt = fb_stmt.where(
                    hash_count < exact_limit,
                    ~Medicine.id.in_(select(hash_cte.c.med_id)),
                )
            fb_stmt = fb_stmt.order_by(category_rank, Medicine.brand_name.asc(), Medicine.id.asc()).limit(exact_limit)
            fb_cte = fb_stmt.cte("fallback_exact_ids")
            exact_branches.append(select(fb_cte.c.med_id, literal("exact").label("source_group")))

        exact_union_cte = None
        if len(exact_branches) == 1:
            exact_union_cte = exact_branches[0].cte("exact_union_ids")
        elif len(exact_branches) > 1:
            exact_union_cte = union_all(*exact_branches).cte("exact_union_ids")

        diff_cte = None
        if has_valid_ing_groups and different_limit > 0:
            diff_stmt = self._build_same_ingredient_base_stmt(
                reference_id=reference.id,
                ing_groups=ing_groups,
                all_valid_ids=all_valid_ids,
                include_discontinued=include_discontinued,
            )
            if exact_union_cte is not None:
                diff_stmt = diff_stmt.where(~Medicine.id.in_(select(exact_union_cte.c.med_id)))
            diff_stmt = (
                diff_stmt.with_only_columns(
                    Medicine.id.label("med_id"),
                    literal("diff").label("source_group"),
                )
                .order_by(Medicine.id.asc())
                .limit(different_limit)
            )
            diff_cte = diff_stmt.cte("diff_ids")

        same_id_selects = []
        if exact_union_cte is not None:
            same_id_selects.append(select(exact_union_cte.c.med_id))
        if diff_cte is not None:
            same_id_selects.append(select(diff_cte.c.med_id))

        same_union_cte = None
        if len(same_id_selects) == 1:
            same_union_cte = same_id_selects[0].cte("same_ingredient_ids")
        elif len(same_id_selects) > 1:
            same_union_cte = union_all(*same_id_selects).cte("same_ingredient_ids")

        alt_cte = None
        if alternative_limit > 0:
            alt_ing_filter = self._build_alternative_filter(ref_specs)
            if alt_ing_filter is not None:
                has_alt_ingredient = (
                    select(MedicineIngredient.id)
                    .where(
                        MedicineIngredient.medicine_id == Medicine.id,
                        alt_ing_filter,
                    )
                    .exists()
                )
                alt_stmt = select(
                    Medicine.id.label("med_id"),
                    literal("alt").label("source_group"),
                ).where(
                    has_alt_ingredient,
                    Medicine.id != reference.id,
                )
                if same_union_cte is not None:
                    alt_stmt = alt_stmt.where(~Medicine.id.in_(select(same_union_cte.c.med_id)))
                if not include_discontinued:
                    alt_stmt = alt_stmt.where(Medicine.is_discontinued.is_(False))
                alt_stmt = alt_stmt.order_by(Medicine.brand_name.asc(), Medicine.id.asc()).limit(alternative_limit)
                alt_cte = alt_stmt.cte("alt_ids")

        candidate_branches = []
        if exact_union_cte is not None:
            candidate_branches.append(select(exact_union_cte.c.med_id, exact_union_cte.c.source_group))
        if diff_cte is not None:
            candidate_branches.append(select(diff_cte.c.med_id, diff_cte.c.source_group))
        if alt_cte is not None:
            candidate_branches.append(select(alt_cte.c.med_id, alt_cte.c.source_group))

        if not candidate_branches:
            return [], False

        if len(candidate_branches) == 1:
            cand_cte = candidate_branches[0].cte("candidate_pool_ids")
        else:
            cand_cte = union_all(*candidate_branches).cte("candidate_pool_ids")

        outer_stmt = (
            select(Medicine, cand_cte.c.source_group)
            .join(cand_cte, cand_cte.c.med_id == Medicine.id)
            .options(*self._medicine_load_options(include_prices=include_prices))
        )
        rows = self.db.execute(outer_stmt).unique().all()

        candidates: list[Medicine] = []
        seen_ids: set[int] = set()
        exact_pool_count = 0
        for med, source_group in rows:
            if source_group == "exact":
                exact_pool_count += 1
            if med.id not in seen_ids:
                seen_ids.add(med.id)
                candidates.append(med)

        return candidates, (exact_limit > 0 and exact_pool_count >= exact_limit)

    def find_equivalents_by_medicine_id(
        self,
        medicine_id: int,
        *,
        include_discontinued: bool = False,
        limit_per_group: int = 10,
        offset: int = 0,
        include_non_exact: bool = True,
        include_prices: bool = False,
    ) -> EquivalenceSearchResult:
        """Find and classify equivalent medicines for a stored PostgreSQL medicine ID."""
        reference = self._load_medicine(medicine_id)
        return self.find_equivalents_for_medicine(
            reference,
            include_discontinued=include_discontinued,
            limit_per_group=limit_per_group,
            offset=offset,
            include_non_exact=include_non_exact,
            include_prices=include_prices,
        )

    def find_equivalents_for_medicine(
        self,
        reference: Medicine,
        *,
        include_discontinued: bool = False,
        limit_per_group: int = 10,
        offset: int = 0,
        include_non_exact: bool = True,
        include_prices: bool = False,
    ) -> EquivalenceSearchResult:
        """Find and classify equivalents from PostgreSQL without LLM or price-based ranking."""
        ref_specs, ref_uncertainties = _extract_ingredient_specs(reference)
        ref_form = _extract_formulation_profile(reference)

        warnings: list[str] = list(ref_uncertainties)
        if not ref_specs:
            warnings.append(
                "Reference medicine has no active ingredient records; insufficient evidence to find equivalents."
            )
            return EquivalenceSearchResult(
                reference_medicine_id=reference.id,
                reference_brand_name=reference.brand_name,
                reference_dosage_form=ref_form.dosage_form or reference.dosage_form,
                reference_route=ref_form.route or reference.route,
                reference_strength=reference.strength,
                reference_pack_size=reference.pack_size,
                reference_pack_unit=reference.pack_unit,
                reference_pack_label=reference.pack_label,
                has_complete_composition=False,
                warnings=warnings,
            )

        ref_missing_strength = any(not spec.has_complete_strength for spec in ref_specs.values())
        ref_missing_formulation = not ref_form.dosage_form or not ref_form.route
        has_complete_ref = not ref_uncertainties and not ref_missing_strength and not ref_missing_formulation
        if ref_missing_strength:
            warnings.append(
                "Reference medicine is missing strength/unit on one or more active ingredients; "
                "exact composition matches cannot be confirmed."
            )
        if ref_missing_formulation:
            warnings.append(
                "Reference medicine is missing dosage form or administration route; "
                "exact formulation matches cannot be confirmed."
            )

        exact_fetch_limit = offset + limit_per_group + 5
        diff_fetch_limit = (limit_per_group + 4) if include_non_exact else 0
        alt_fetch_limit = (limit_per_group + 2) if include_non_exact else 0

        # Derive ingredient IDs directly from eager-loaded reference ingredients when canonical
        # (ingredients.normalized_name has a unique constraint), avoiding an extra DB round-trip.
        all_canonical = bool(reference.ingredients) and all(
            link.ingredient is not None
            and link.ingredient.normalized_name
            and link.ingredient.normalized_name == normalize_ingredient_name(link.ingredient.normalized_name)
            and spec.ingredient_id is not None
            for link in reference.ingredients
            for spec in [ref_specs.get(normalize_ingredient_name(link.ingredient.normalized_name))]
            if spec is not None
        )
        if all_canonical:
            ing_id_map: dict[str, list[int]] = {}
            for link in reference.ingredients:
                if link.ingredient is None:
                    continue
                canon = normalize_ingredient_name(link.ingredient.normalized_name)
                if canon in ref_specs:
                    ing_id_map.setdefault(canon, [])
                    if link.ingredient_id not in ing_id_map[canon]:
                        ing_id_map[canon].append(link.ingredient_id)
            if set(ing_id_map.keys()) != set(ref_specs.keys()):
                ing_id_map = self._resolve_matching_ingredient_ids(ref_specs.keys())
        else:
            ing_id_map = self._resolve_matching_ingredient_ids(ref_specs.keys())
        candidates, exact_hit_limit = self._fetch_and_load_candidates_cte(
            reference=reference,
            ref_form=ref_form,
            ing_groups=list(ing_id_map.values()),
            ref_specs=ref_specs,
            include_discontinued=include_discontinued,
            exact_limit=exact_fetch_limit,
            different_limit=diff_fetch_limit,
            alternative_limit=alt_fetch_limit,
            include_prices=include_prices,
        )

        exact_matches: list[EquivalenceMatch] = []
        different_form_or_strength: list[EquivalenceMatch] = []
        therapeutic_alternatives: list[EquivalenceMatch] = []

        for candidate in candidates:
            result = compare_medicines(reference, candidate)
            if result.classification == MatchClassification.EXACT_COMPOSITION_MATCH:
                exact_matches.append(result)
            elif result.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH:
                different_form_or_strength.append(result)
            elif result.classification == MatchClassification.THERAPEUTIC_ALTERNATIVE:
                therapeutic_alternatives.append(result)

        category_priority = {"jan_aushadhi": 0, "generic": 1, "branded": 2}

        def _sort_key(item: EquivalenceMatch) -> tuple[int, bool, int, str, int]:
            return (
                CLASSIFICATION_ORDER[item.classification],
                item.is_discontinued,
                category_priority.get(item.category, 3),
                item.brand_name.lower(),
                item.candidate_id,
            )

        exact_matches.sort(key=_sort_key)
        different_form_or_strength.sort(key=_sort_key)
        therapeutic_alternatives.sort(key=_sort_key)

        has_more_exact = len(exact_matches) > (offset + limit_per_group) or (
            exact_hit_limit and len(exact_matches) >= limit_per_group
        )
        has_more_diff = len(different_form_or_strength) > limit_per_group
        has_more_alt = len(therapeutic_alternatives) > limit_per_group

        exact_matches = exact_matches[offset : offset + limit_per_group]
        different_form_or_strength = different_form_or_strength[:limit_per_group] if include_non_exact else []
        therapeutic_alternatives = therapeutic_alternatives[:limit_per_group] if include_non_exact else []

        combined = exact_matches + different_form_or_strength + therapeutic_alternatives
        selected_ids = {m.candidate_id for m in exact_matches}

        return EquivalenceSearchResult(
            reference_medicine_id=reference.id,
            reference_brand_name=reference.brand_name,
            reference_dosage_form=ref_form.dosage_form or reference.dosage_form,
            reference_route=ref_form.route or reference.route,
            reference_strength=reference.strength,
            reference_pack_size=reference.pack_size,
            reference_pack_unit=reference.pack_unit,
            reference_pack_label=reference.pack_label,
            has_complete_composition=has_complete_ref,
            warnings=warnings,
            exact_matches=exact_matches,
            different_formulation_or_strength=different_form_or_strength,
            therapeutic_alternatives=therapeutic_alternatives,
            matches=combined,
            has_more_exact=has_more_exact,
            has_more_different_formulation=has_more_diff,
            has_more_therapeutic_alternatives=has_more_alt,
            candidate_models={c.id: c for c in candidates if c.id in selected_ids},
        )

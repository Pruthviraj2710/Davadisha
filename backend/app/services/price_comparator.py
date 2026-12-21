from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Iterable

from sqlalchemy import select
from sqlalchemy.orm import Session, defer, joinedload
from sqlalchemy.orm.attributes import set_committed_value

from app.models.medicine import Medicine, MedicineIngredient, MedicinePrice
from app.services.medicine_matcher import (
    EquivalenceMatch,
    MatchClassification,
    MedicineEquivalenceMatcher,
    compare_medicines,
)
from app.utils.normalization import normalize_text

CATEGORY_RANK: dict[str, int] = {
    "jan_aushadhi": 0,
    "generic": 1,
    "branded": 2,
}

PACK_UNIT_CONVERSION: dict[str, tuple[str, Decimal]] = {
    "tablet": ("tablet", Decimal("1")),
    "tablets": ("tablet", Decimal("1")),
    "tab": ("tablet", Decimal("1")),
    "tabs": ("tablet", Decimal("1")),
    "capsule": ("capsule", Decimal("1")),
    "capsules": ("capsule", Decimal("1")),
    "cap": ("capsule", Decimal("1")),
    "caps": ("capsule", Decimal("1")),
    "unit": ("unit", Decimal("1")),
    "units": ("unit", Decimal("1")),
    "injection": ("injection", Decimal("1")),
    "injections": ("injection", Decimal("1")),
    "sachet": ("sachet", Decimal("1")),
    "sachets": ("sachet", Decimal("1")),
    "respule": ("respule", Decimal("1")),
    "respules": ("respule", Decimal("1")),
    "lozenge": ("lozenge", Decimal("1")),
    "lozenges": ("lozenge", Decimal("1")),
    "ml": ("ml", Decimal("1")),
    "l": ("ml", Decimal("1000")),
    "ltr": ("ml", Decimal("1000")),
    "g": ("g", Decimal("1")),
    "gm": ("g", Decimal("1")),
    "gms": ("g", Decimal("1")),
    "gram": ("g", Decimal("1")),
    "grams": ("g", Decimal("1")),
    "kg": ("g", Decimal("1000")),
}


@dataclass(frozen=True)
class PriceSnapshot:
    price_available: bool
    price_status: str
    price_display: str
    currency: str
    mrp: Decimal | None
    selling_price: Decimal | None
    effective_price: Decimal | None
    pack_size: Decimal | None
    pack_unit: str | None
    normalized_pack_size: Decimal | None
    normalized_pack_unit: str | None
    pack_label: str | None
    unit_price: Decimal | None
    source: str | None
    source_url: str | None
    source_reference: str | None
    verified: bool
    verification_status: str | None
    last_updated: datetime | None
    unavailable_reason: str | None = None


@dataclass
class PriceComparisonItem:
    candidate_id: int
    brand_name: str
    slug: str
    category: str
    manufacturer_name: str | None
    dosage_form: str | None
    strength: str | None
    route: str | None
    is_discontinued: bool
    classification: MatchClassification
    matching_reasons: list[str]
    mismatches: list[str]
    pack_size_differs: bool
    pack_size_note: str | None
    price_available: bool
    price_status: str
    price_display: str
    comparable: bool
    currency: str
    mrp: Decimal | None
    selling_price: Decimal | None
    effective_price: Decimal | None
    pack_size: Decimal | None
    pack_unit: str | None
    pack_label: str | None
    unit_price: Decimal | None
    savings_per_unit: Decimal | None
    savings_for_reference_pack: Decimal | None
    savings_percentage: Decimal | None
    is_cheaper_than_reference: bool | None
    source: str | None
    source_url: str | None
    source_reference: str | None
    verified: bool
    verification_status: str | None
    last_updated: datetime | None
    unavailable_reason: str | None = None


@dataclass
class ExcludedCandidate:
    candidate_id: int
    brand_name: str
    classification: MatchClassification
    reason: str


@dataclass
class PriceComparisonResult:
    reference_medicine_id: int
    reference_brand_name: str
    reference_category: str
    reference_dosage_form: str | None
    reference_strength: str | None
    reference_route: str | None
    reference_price: PriceSnapshot
    jan_aushadhi_available: bool
    jan_aushadhi_count: int
    comparable_count: int
    unavailable_count: int
    warnings: list[str] = field(default_factory=list)
    comparisons: list[PriceComparisonItem] = field(default_factory=list)
    unavailable_exact_matches: list[PriceComparisonItem] = field(default_factory=list)
    excluded_non_exact: list[ExcludedCandidate] = field(default_factory=list)


def _normalize_pack_quantity(
    pack_size: Decimal | None,
    pack_unit: str | None,
) -> tuple[Decimal | None, str | None]:
    if pack_size is None or pack_size <= 0:
        return None, None
    if not pack_unit or not pack_unit.strip():
        return None, None
    key = normalize_text(pack_unit).rstrip(".")
    if key in PACK_UNIT_CONVERSION:
        base_unit, factor = PACK_UNIT_CONVERSION[key]
        return (pack_size * factor), base_unit
    return pack_size, key


def _select_current_price(medicine: Medicine) -> MedicinePrice | None:
    prices = [p for p in (medicine.prices or []) if p.verification_status != "deprecated"]
    if not prices:
        return None
    current = [p for p in prices if p.is_current]
    pool = current or prices
    pool.sort(key=lambda p: (p.verified, p.last_updated), reverse=True)
    return pool[0]


def extract_price_snapshot(medicine: Medicine) -> PriceSnapshot:
    """Build an honest price & pack-unit snapshot without inventing missing values."""
    price_row = _select_current_price(medicine)
    norm_pack_size, norm_pack_unit = _normalize_pack_quantity(medicine.pack_size, medicine.pack_unit)

    if price_row is None:
        return PriceSnapshot(
            price_available=False,
            price_status="unavailable",
            price_display="Unavailable",
            currency="INR",
            mrp=None,
            selling_price=None,
            effective_price=None,
            pack_size=medicine.pack_size,
            pack_unit=medicine.pack_unit,
            normalized_pack_size=norm_pack_size,
            normalized_pack_unit=norm_pack_unit,
            pack_label=medicine.pack_label,
            unit_price=None,
            source=None,
            source_url=None,
            source_reference=None,
            verified=False,
            verification_status=None,
            last_updated=None,
            unavailable_reason="Price record unavailable in database.",
        )

    effective_price: Decimal | None = None
    if price_row.selling_price is not None and price_row.selling_price > 0:
        effective_price = price_row.selling_price
    elif price_row.mrp is not None and price_row.mrp > 0:
        effective_price = price_row.mrp

    if effective_price is None:
        return PriceSnapshot(
            price_available=False,
            price_status="unavailable",
            price_display="Unavailable",
            currency=price_row.currency,
            mrp=price_row.mrp,
            selling_price=price_row.selling_price,
            effective_price=None,
            pack_size=medicine.pack_size,
            pack_unit=medicine.pack_unit,
            normalized_pack_size=norm_pack_size,
            normalized_pack_unit=norm_pack_unit,
            pack_label=medicine.pack_label,
            unit_price=None,
            source=price_row.source,
            source_url=price_row.source_url,
            source_reference=price_row.source_reference,
            verified=bool(price_row.verified),
            verification_status=price_row.verification_status,
            last_updated=price_row.last_updated,
            unavailable_reason="Price unavailable (missing or non-positive MRP/selling price).",
        )

    unit_price: Decimal | None = None
    unavailable_reason: str | None = None
    if norm_pack_size is not None and norm_pack_size > 0 and norm_pack_unit is not None:
        unit_price = (effective_price / norm_pack_size).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    else:
        unavailable_reason = "Pack size or unit unavailable; per-unit price cannot be calculated."

    formatted_price = f"{price_row.currency} {effective_price.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)}"
    return PriceSnapshot(
        price_available=True,
        price_status="available",
        price_display=formatted_price,
        currency=price_row.currency,
        mrp=price_row.mrp,
        selling_price=price_row.selling_price,
        effective_price=effective_price,
        pack_size=medicine.pack_size,
        pack_unit=medicine.pack_unit,
        normalized_pack_size=norm_pack_size,
        normalized_pack_unit=norm_pack_unit,
        pack_label=medicine.pack_label,
        unit_price=unit_price,
        source=price_row.source,
        source_url=price_row.source_url,
        source_reference=price_row.source_reference,
        verified=bool(price_row.verified),
        verification_status=price_row.verification_status,
        last_updated=price_row.last_updated,
        unavailable_reason=unavailable_reason,
    )


def compare_prices(
    reference: Medicine,
    candidates: Iterable[Medicine | tuple[Medicine, EquivalenceMatch]],
) -> PriceComparisonResult:
    """
    Compare prices strictly across EXACT_COMPOSITION_MATCH medicines with known
    pack sizes, compatible pack units, and valid prices. Never ranks by price alone.
    """
    ref_snapshot = extract_price_snapshot(reference)
    warnings: list[str] = []
    if not ref_snapshot.price_available:
        warnings.append("Reference medicine price is unavailable; savings cannot be calculated.")
    elif ref_snapshot.unit_price is None:
        warnings.append("Reference medicine pack size/unit is unavailable; unit savings cannot be calculated.")

    comparable_items: list[PriceComparisonItem] = []
    unavailable_items: list[PriceComparisonItem] = []
    excluded_non_exact: list[ExcludedCandidate] = []

    for entry in candidates:
        if isinstance(entry, tuple):
            cand, match = entry
        else:
            cand = entry
            match = compare_medicines(reference, cand)

        if cand.id == reference.id:
            continue

        if match.classification != MatchClassification.EXACT_COMPOSITION_MATCH:
            excluded_non_exact.append(
                ExcludedCandidate(
                    candidate_id=cand.id,
                    brand_name=cand.brand_name,
                    classification=match.classification,
                    reason=(
                        f"Excluded from price comparison ({match.classification.value}): "
                        "only EXACT_COMPOSITION_MATCH medicines are price-compared."
                    ),
                )
            )
            continue

        cand_snapshot = extract_price_snapshot(cand)

        comparable = False
        savings_per_unit: Decimal | None = None
        savings_for_ref_pack: Decimal | None = None
        savings_pct: Decimal | None = None
        is_cheaper: bool | None = None
        reason = cand_snapshot.unavailable_reason

        if not cand_snapshot.price_available:
            reason = cand_snapshot.unavailable_reason or "Price unavailable."
        elif cand_snapshot.unit_price is None:
            reason = cand_snapshot.unavailable_reason or "Candidate pack size/unit unavailable."
        elif not ref_snapshot.price_available or ref_snapshot.unit_price is None:
            reason = "Reference medicine price or pack size unavailable; savings cannot be computed."
        elif cand_snapshot.currency != ref_snapshot.currency:
            reason = f"Currency mismatch ({ref_snapshot.currency} vs {cand_snapshot.currency})."
        elif (
            cand_snapshot.normalized_pack_unit != ref_snapshot.normalized_pack_unit
            or ref_snapshot.normalized_pack_size is None
        ):
            reason = (
                f"Incompatible pack units ({ref_snapshot.normalized_pack_unit or 'unknown'} "
                f"vs {cand_snapshot.normalized_pack_unit or 'unknown'})."
            )
        else:
            comparable = True
            reason = None
            diff_per_unit = ref_snapshot.unit_price - cand_snapshot.unit_price
            savings_per_unit = diff_per_unit.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
            savings_for_ref_pack = (diff_per_unit * ref_snapshot.normalized_pack_size).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            savings_pct = ((diff_per_unit / ref_snapshot.unit_price) * Decimal("100")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            is_cheaper = diff_per_unit > Decimal("0")

        item = PriceComparisonItem(
            candidate_id=cand.id,
            brand_name=cand.brand_name,
            slug=cand.slug,
            category=cand.category,
            manufacturer_name=match.manufacturer_name,
            dosage_form=match.dosage_form,
            strength=match.strength,
            route=match.route,
            is_discontinued=match.is_discontinued,
            classification=match.classification,
            matching_reasons=match.matching_reasons,
            mismatches=match.mismatches,
            pack_size_differs=match.pack_size_differs,
            pack_size_note=match.pack_size_note,
            price_available=cand_snapshot.price_available,
            price_status=cand_snapshot.price_status,
            price_display=cand_snapshot.price_display,
            comparable=comparable,
            currency=cand_snapshot.currency,
            mrp=cand_snapshot.mrp,
            selling_price=cand_snapshot.selling_price,
            effective_price=cand_snapshot.effective_price,
            pack_size=cand_snapshot.pack_size,
            pack_unit=cand_snapshot.pack_unit,
            pack_label=cand_snapshot.pack_label,
            unit_price=cand_snapshot.unit_price,
            savings_per_unit=savings_per_unit,
            savings_for_reference_pack=savings_for_ref_pack,
            savings_percentage=savings_pct,
            is_cheaper_than_reference=is_cheaper,
            source=cand_snapshot.source,
            source_url=cand_snapshot.source_url,
            source_reference=cand_snapshot.source_reference,
            verified=cand_snapshot.verified,
            verification_status=cand_snapshot.verification_status,
            last_updated=cand_snapshot.last_updated,
            unavailable_reason=reason,
        )
        if comparable:
            comparable_items.append(item)
        else:
            unavailable_items.append(item)

    # Composite ranking: NEVER rank by price alone.
    # Order by: comparable -> active -> verified price -> source category -> unit_price -> brand_name -> id
    def _sort_key(item: PriceComparisonItem) -> tuple[bool, bool, bool, int, Decimal, str, int]:
        return (
            not item.comparable,
            item.is_discontinued,
            not item.verified,
            CATEGORY_RANK.get(item.category, 3),
            item.unit_price if item.unit_price is not None else Decimal("999999999"),
            item.brand_name.lower(),
            item.candidate_id,
        )

    comparable_items.sort(key=_sort_key)
    unavailable_items.sort(key=_sort_key)
    all_items = comparable_items + unavailable_items

    ja_count = sum(1 for item in all_items if item.category == "jan_aushadhi")

    return PriceComparisonResult(
        reference_medicine_id=reference.id,
        reference_brand_name=reference.brand_name,
        reference_category=reference.category,
        reference_dosage_form=reference.dosage_form,
        reference_strength=reference.strength,
        reference_route=reference.route,
        reference_price=ref_snapshot,
        jan_aushadhi_available=ja_count > 0,
        jan_aushadhi_count=ja_count,
        comparable_count=len(comparable_items),
        unavailable_count=len(unavailable_items),
        warnings=warnings,
        comparisons=all_items,
        unavailable_exact_matches=unavailable_items,
        excluded_non_exact=excluded_non_exact,
    )


def fetch_selected_current_prices(
    db: Session,
    medicine_models: dict[int, Medicine],
) -> None:
    """Fetch active/current MedicinePrice rows ONLY for selected candidate medicines in one batched query."""
    if not medicine_models:
        return

    med_ids = list(medicine_models.keys())
    stmt = (
        select(MedicinePrice)
        .where(
            MedicinePrice.medicine_id.in_(med_ids),
            MedicinePrice.verification_status != "deprecated",
        )
        .order_by(
            MedicinePrice.medicine_id.asc(),
            MedicinePrice.is_current.desc(),
            MedicinePrice.verified.desc(),
            MedicinePrice.last_updated.desc(),
        )
    )
    grouped: dict[int, list[MedicinePrice]] = {mid: [] for mid in med_ids}
    for price_row in db.execute(stmt).scalars().all():
        grouped[price_row.medicine_id].append(price_row)

    for mid, med in medicine_models.items():
        set_committed_value(med, "prices", grouped.get(mid, []))


class PriceComparator:
    """Queries PostgreSQL exact-composition equivalents and performs unit-price comparisons."""

    def __init__(self, db: Session):
        self.db = db
        self.matcher = MedicineEquivalenceMatcher(db)

    def _load_medicine_with_prices(self, medicine_id: int) -> Medicine:
        stmt = (
            select(Medicine)
            .options(
                defer(Medicine.search_vector),
                joinedload(Medicine.manufacturer),
                joinedload(Medicine.ingredients).joinedload(MedicineIngredient.ingredient),
                joinedload(Medicine.prices),
            )
            .where(Medicine.id == medicine_id)
        )
        med = self.db.execute(stmt).unique().scalar_one_or_none()
        if med is None:
            raise ValueError(f"Medicine with id={medicine_id} was not found.")
        return med

    def compare_for_medicine_id(
        self,
        medicine_id: int,
        *,
        include_discontinued: bool = False,
        limit_exact_matches: int = 10,
    ) -> PriceComparisonResult:
        """Load reference and exact-composition equivalents from PostgreSQL and compare unit prices."""
        reference = self._load_medicine_with_prices(medicine_id)
        match_result = self.matcher.find_equivalents_for_medicine(
            reference,
            include_discontinued=include_discontinued,
            limit_per_group=limit_exact_matches,
            include_prices=False,
        )

        exact_match_map = {m.candidate_id: m for m in match_result.exact_matches}
        candidate_models = match_result.candidate_models
        fetch_selected_current_prices(self.db, candidate_models)

        pairs: list[tuple[Medicine, EquivalenceMatch]] = [
            (candidate_models[cid], exact_match_map[cid])
            for cid in exact_match_map
            if cid in candidate_models
        ]
        result = compare_prices(reference, pairs)

        # Preserve any matcher composition warnings & record non-exact matches as excluded from price comparison
        result.warnings = match_result.warnings + result.warnings
        for non_exact in (
            match_result.different_formulation_or_strength + match_result.therapeutic_alternatives
        ):
            result.excluded_non_exact.append(
                ExcludedCandidate(
                    candidate_id=non_exact.candidate_id,
                    brand_name=non_exact.brand_name,
                    classification=non_exact.classification,
                    reason=(
                        f"Excluded from price comparison ({non_exact.classification.value}): "
                        "only EXACT_COMPOSITION_MATCH medicines are price-compared."
                    ),
                )
            )
        return result

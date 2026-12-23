from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.admin import AuditLog
from app.models.medicine import Medicine, MedicineIngredient
from app.schemas.savings import (
    AppliedSavingsFiltersResponse,
    ComparedMedicineFilterOptionResponse,
    ComparisonMedicineSnapshotResponse,
    CostSummaryResponse,
    MonthlySavingsBucketResponse,
    SavedComparisonRecordResponse,
    SavingsDashboardResponse,
)
from app.services.medicine_matcher import MatchClassification, compare_medicines
from app.services.price_comparator import compare_prices

COMPARISON_ENTITY_TYPE = "medicine_comparison"
COMPARISON_ACTION = "explicit_comparison"
MONTH_ABBREVIATIONS = (
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)


class ComparisonValidationError(ValueError):
    """Raised when medicines cannot be compared or lack valid prices/pack sizes."""


class ComparisonConflictError(ValueError):
    """Raised when a comparison request is semantically invalid (e.g., same medicine or non-exact match)."""


class ComparisonNotFoundError(LookupError):
    """Raised when referenced medicines do not exist."""


def _to_decimal(value: Any, default: str = "0.00") -> Decimal:
    if value is None or value == "":
        return Decimal(default)
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return Decimal(default)


def _to_optional_decimal(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def _parse_iso_datetime(value: Any) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=timezone.utc)
        return parsed
    except ValueError:
        return None


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _month_label(year: int, month: int) -> str:
    abbr = MONTH_ABBREVIATIONS[month - 1]
    return f"{abbr} {year}"


def _load_medicine_for_comparison(db: Session, medicine_id: int) -> Medicine | None:
    stmt = (
        select(Medicine)
        .options(
            selectinload(Medicine.manufacturer),
            selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
            selectinload(Medicine.prices),
        )
        .where(Medicine.id == medicine_id)
    )
    return db.execute(stmt).scalar_one_or_none()


def record_explicit_comparison(
    db: Session,
    *,
    user_id: int,
    reference_medicine_id: int,
    alternative_medicine_id: int,
) -> SavedComparisonRecordResponse:
    """
    Validate equivalence and pricing against real PostgreSQL records using
    existing matching and price-comparison services, and persist an audit-log entry
    scoped to the authenticated user.
    """
    if user_id <= 0:
        raise ComparisonValidationError("Authenticated user ownership is required.")
    if reference_medicine_id == alternative_medicine_id:
        raise ComparisonValidationError("Reference and alternative medicine IDs must be different.")

    reference = _load_medicine_for_comparison(db, reference_medicine_id)
    if reference is None:
        raise ComparisonNotFoundError(f"Reference medicine with id={reference_medicine_id} was not found.")

    alternative = _load_medicine_for_comparison(db, alternative_medicine_id)
    if alternative is None:
        raise ComparisonNotFoundError(f"Alternative medicine with id={alternative_medicine_id} was not found.")

    match = compare_medicines(reference, alternative)
    if match.classification != MatchClassification.EXACT_COMPOSITION_MATCH:
        mismatch_note = "; ".join(match.mismatches) if match.mismatches else "Pharmaceutical details do not match."
        raise ComparisonConflictError(
            f"Cannot record savings for non-equivalent medicines ({match.classification.value}): {mismatch_note}"
        )

    price_result = compare_prices(reference, [(alternative, match)])
    ref_snapshot = price_result.reference_price
    if not price_result.comparisons:
        raise ComparisonConflictError("Selected alternative could not be compared.")

    item = price_result.comparisons[0]
    if not item.comparable or not ref_snapshot.price_available or item.effective_price is None:
        reason = item.unavailable_reason or "; ".join(price_result.warnings) or "Prices or pack sizes unavailable."
        raise ComparisonConflictError(f"Savings cannot be calculated without valid prices and pack sizes: {reason}")

    if (
        ref_snapshot.effective_price is None
        or ref_snapshot.unit_price is None
        or item.unit_price is None
        or item.savings_per_unit is None
        or item.savings_for_reference_pack is None
        or item.savings_percentage is None
    ):
        raise ComparisonConflictError("Verified unit prices or savings values are incomplete for this medicine pair.")

    original_pack_cost = ref_snapshot.effective_price.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    estimated_savings = item.savings_for_reference_pack.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    # Keep original_pack_cost - alternative_comparable_cost == estimated_savings exact to two decimal places.
    alternative_comparable_cost = (original_pack_cost - estimated_savings).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    payload: dict[str, Any] = {
        "schema_version": 1,
        "classification": match.classification.value,
        "pack_size_differs": bool(item.pack_size_differs),
        "pack_size_note": item.pack_size_note,
        "currency": item.currency,
        "original_medicine": {
            "medicine_id": reference.id,
            "brand_name": reference.brand_name,
            "category": reference.category,
            "manufacturer_name": reference.manufacturer.name if reference.manufacturer else None,
            "dosage_form": reference.dosage_form,
            "strength": reference.strength,
            "pack_size": str(ref_snapshot.pack_size) if ref_snapshot.pack_size is not None else None,
            "pack_unit": ref_snapshot.pack_unit,
            "pack_label": ref_snapshot.pack_label,
            "effective_price": str(original_pack_cost),
            "unit_price": str(ref_snapshot.unit_price),
            "currency": ref_snapshot.currency,
            "source": ref_snapshot.source,
            "source_url": ref_snapshot.source_url,
            "last_updated": ref_snapshot.last_updated.isoformat() if ref_snapshot.last_updated else None,
            "verified": bool(ref_snapshot.verified),
            "verification_status": ref_snapshot.verification_status,
        },
        "alternative_medicine": {
            "medicine_id": alternative.id,
            "brand_name": alternative.brand_name,
            "category": alternative.category,
            "manufacturer_name": item.manufacturer_name,
            "dosage_form": item.dosage_form,
            "strength": item.strength,
            "pack_size": str(item.pack_size) if item.pack_size is not None else None,
            "pack_unit": item.pack_unit,
            "pack_label": item.pack_label,
            "effective_price": str(item.effective_price.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
            "unit_price": str(item.unit_price),
            "currency": item.currency,
            "source": item.source,
            "source_url": item.source_url,
            "last_updated": item.last_updated.isoformat() if item.last_updated else None,
            "verified": bool(item.verified),
            "verification_status": item.verification_status,
        },
        "original_pack_cost": str(original_pack_cost),
        "alternative_comparable_cost": str(alternative_comparable_cost),
        "savings_per_unit": str(item.savings_per_unit),
        "estimated_savings": str(estimated_savings),
        "savings_percentage": str(item.savings_percentage),
    }

    log_entry = AuditLog(
        user_id=user_id,
        entity_type=COMPARISON_ENTITY_TYPE,
        entity_id=reference.id,
        action=COMPARISON_ACTION,
        changes_payload=payload,
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)

    parsed = _parse_audit_log_record(log_entry)
    if parsed is None:
        raise RuntimeError("Persisted comparison record could not be serialized.")
    return parsed


def _parse_snapshot(raw: dict[str, Any]) -> ComparisonMedicineSnapshotResponse:
    return ComparisonMedicineSnapshotResponse(
        medicine_id=int(raw["medicine_id"]),
        brand_name=str(raw["brand_name"]),
        category=str(raw.get("category") or "branded"),
        manufacturer_name=raw.get("manufacturer_name"),
        dosage_form=raw.get("dosage_form"),
        strength=raw.get("strength"),
        pack_size=_to_optional_decimal(raw.get("pack_size")),
        pack_unit=raw.get("pack_unit"),
        pack_label=raw.get("pack_label"),
        effective_price=_to_decimal(raw.get("effective_price")),
        unit_price=_to_decimal(raw.get("unit_price"), default="0.0000"),
        currency=str(raw.get("currency") or "INR"),
        source=raw.get("source"),
        source_url=raw.get("source_url"),
        last_updated=_parse_iso_datetime(raw.get("last_updated")),
        verified=bool(raw.get("verified", False)),
        verification_status=raw.get("verification_status"),
    )


def _parse_audit_log_record(log: AuditLog) -> SavedComparisonRecordResponse | None:
    payload = log.changes_payload
    if not isinstance(payload, dict):
        return None
    orig_raw = payload.get("original_medicine")
    alt_raw = payload.get("alternative_medicine")
    if not isinstance(orig_raw, dict) or not isinstance(alt_raw, dict):
        return None

    try:
        original = _parse_snapshot(orig_raw)
        alternative = _parse_snapshot(alt_raw)
    except (KeyError, TypeError, ValueError):
        return None

    return SavedComparisonRecordResponse(
        id=int(log.id),
        compared_at=_ensure_utc(log.created_at),
        classification=str(payload.get("classification") or MatchClassification.EXACT_COMPOSITION_MATCH.value),
        pack_size_differs=bool(payload.get("pack_size_differs", False)),
        pack_size_note=payload.get("pack_size_note"),
        currency=str(payload.get("currency") or "INR"),
        original_medicine=original,
        alternative_medicine=alternative,
        original_pack_cost=_to_decimal(payload.get("original_pack_cost")),
        alternative_comparable_cost=_to_decimal(payload.get("alternative_comparable_cost")),
        savings_per_unit=_to_decimal(payload.get("savings_per_unit"), default="0.0000"),
        estimated_savings=_to_decimal(payload.get("estimated_savings")),
        savings_percentage=_to_decimal(payload.get("savings_percentage")),
    )


def _matches_medicine_filter(record: SavedComparisonRecordResponse, medicine_filter: str) -> bool:
    needle = medicine_filter.strip().lower()
    if not needle:
        return True
    if needle.isdigit():
        target_id = int(needle)
        if record.original_medicine.medicine_id == target_id or record.alternative_medicine.medicine_id == target_id:
            return True
    return (
        needle in record.original_medicine.brand_name.lower()
        or needle in record.alternative_medicine.brand_name.lower()
    )


def get_savings_dashboard(
    db: Session,
    *,
    user_id: int,
    date_from: date | None = None,
    date_to: date | None = None,
    medicine: str | None = None,
    verified_alternative_only: bool = False,
    limit: int = 50,
) -> SavingsDashboardResponse:
    """
    Aggregate real savings KPIs, cost summaries, monthly series, and recent comparison
    records solely from explicitly persisted AuditLog comparison entries owned by `user_id`.
    """
    if user_id <= 0:
        raise ComparisonValidationError("Authenticated user ownership is required.")
    if date_from is not None and date_to is not None and date_from > date_to:
        raise ComparisonValidationError("'date_from' cannot be later than 'date_to'.")

    all_stmt = (
        select(AuditLog)
        .where(
            AuditLog.entity_type == COMPARISON_ENTITY_TYPE,
            AuditLog.action == COMPARISON_ACTION,
            AuditLog.user_id == user_id,
        )
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
    )
    raw_logs = list(db.execute(all_stmt).scalars().all())
    all_records = [parsed for log in raw_logs if (parsed := _parse_audit_log_record(log)) is not None]

    # Collect distinct compared medicines across all stored comparisons for filter autocomplete.
    med_options_map: dict[int, ComparedMedicineFilterOptionResponse] = {}
    for rec in all_records:
        for med in (rec.original_medicine, rec.alternative_medicine):
            if med.medicine_id not in med_options_map:
                med_options_map[med.medicine_id] = ComparedMedicineFilterOptionResponse(
                    medicine_id=med.medicine_id,
                    brand_name=med.brand_name,
                    category=med.category,
                )
    available_medicines = sorted(med_options_map.values(), key=lambda m: m.brand_name.lower())

    start_dt = datetime.combine(date_from, time.min, tzinfo=timezone.utc) if date_from is not None else None
    end_exclusive_dt = (
        datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=timezone.utc) if date_to is not None else None
    )
    clean_medicine = medicine.strip() if medicine and medicine.strip() else None

    filtered: list[SavedComparisonRecordResponse] = []
    for rec in all_records:
        if start_dt is not None and rec.compared_at < start_dt:
            continue
        if end_exclusive_dt is not None and rec.compared_at >= end_exclusive_dt:
            continue
        if clean_medicine is not None and not _matches_medicine_filter(rec, clean_medicine):
            continue
        if verified_alternative_only and not rec.alternative_medicine.verified:
            continue
        filtered.append(rec)

    total_estimated_savings = Decimal("0.00")
    original_total_cost = Decimal("0.00")
    alternative_total_cost = Decimal("0.00")
    distinct_medicine_ids: set[int] = set()
    verified_alt_count = 0
    monthly_buckets: dict[tuple[int, int], dict[str, Any]] = defaultdict(
        lambda: {
            "count": 0,
            "original_cost": Decimal("0.00"),
            "alternative_cost": Decimal("0.00"),
            "estimated_savings": Decimal("0.00"),
        }
    )

    for rec in filtered:
        total_estimated_savings += rec.estimated_savings
        original_total_cost += rec.original_pack_cost
        alternative_total_cost += rec.alternative_comparable_cost
        distinct_medicine_ids.add(rec.original_medicine.medicine_id)
        if rec.alternative_medicine.verified:
            verified_alt_count += 1

        month_key = (rec.compared_at.year, rec.compared_at.month)
        bucket = monthly_buckets[month_key]
        bucket["count"] += 1
        bucket["original_cost"] += rec.original_pack_cost
        bucket["alternative_cost"] += rec.alternative_comparable_cost
        bucket["estimated_savings"] += rec.estimated_savings

    total_estimated_savings = total_estimated_savings.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    original_total_cost = original_total_cost.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    alternative_total_cost = alternative_total_cost.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    net_savings = (original_total_cost - alternative_total_cost).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    avg_pct: Decimal | None = None
    if original_total_cost > Decimal("0.00"):
        avg_pct = ((net_savings / original_total_cost) * Decimal("100")).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

    monthly_series: list[MonthlySavingsBucketResponse] = []
    for year, month in sorted(monthly_buckets.keys()):
        bucket = monthly_buckets[(year, month)]
        monthly_series.append(
            MonthlySavingsBucketResponse(
                month=f"{year:04d}-{month:02d}",
                label=_month_label(year, month),
                comparison_count=int(bucket["count"]),
                original_cost=bucket["original_cost"].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                alternative_cost=bucket["alternative_cost"].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                estimated_savings=bucket["estimated_savings"].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
            )
        )

    dominant_currency = filtered[0].currency if filtered else "INR"
    return SavingsDashboardResponse(
        total_estimated_savings=total_estimated_savings,
        total_medicines_compared=len(distinct_medicine_ids),
        total_comparisons=len(filtered),
        verified_alternative_comparisons=verified_alt_count,
        cost_summary=CostSummaryResponse(
            currency=dominant_currency,
            original_total_cost=original_total_cost,
            alternative_total_cost=alternative_total_cost,
            net_savings=net_savings,
            average_savings_percentage=avg_pct,
        ),
        monthly_savings=monthly_series,
        recent_comparisons=filtered[:limit],
        available_medicines=available_medicines,
        filters=AppliedSavingsFiltersResponse(
            date_from=date_from,
            date_to=date_to,
            medicine=clean_medicine,
            verified_alternative_only=verified_alternative_only,
        ),
        has_any_history=len(all_records) > 0,
        storage_note=(
            "Comparison history is stored in PostgreSQL (audit_logs) only when a user explicitly records "
            "an exact-composition comparison with available prices and known pack sizes. No synthetic or "
            "backfilled monthly history is generated."
        ),
    )

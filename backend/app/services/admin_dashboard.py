from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any

from sqlalchemy import and_, case, exists, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.models.admin import AuditLog, DataImportBatch, User
from app.models.medicine import (
    Ingredient,
    Manufacturer,
    Medicine,
    MedicineIngredient,
    MedicinePrice,
    MedicineSource,
)
from app.schemas.admin import (
    AdminAuditLogResponse,
    AdminDataImportBatchResponse,
    AdminDatasetImportResponse,
    AdminImportHistoryResponse,
    AdminIngredientInput,
    AdminMedicineCreateRequest,
    AdminMedicineDetailResponse,
    AdminMedicineListResponse,
    AdminMedicineRowResponse,
    AdminMedicineUpdateRequest,
    AdminOverviewResponse,
    AdminPriceUpdateRequest,
    ImportDatasetFormatLiteral,
)
from app.schemas.medicine import (
    ManufacturerResponse,
    MedicineIngredientResponse,
    MedicinePriceResponse,
    MedicineSourceResponse,
)
from app.services.import_service import (
    _classify_indian_medicine_category,
    _detect_pmbi_dosage_form,
    _infer_pmbi_pack_unit,
    refresh_medicine_search_vector,
)
from app.utils.normalization import (
    compute_composition_hash,
    compute_import_fingerprint,
    format_medicine_strength,
    infer_route_from_dosage_form,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_text,
    parse_composition_segment,
    parse_pack_size_label,
    parse_strength_text,
    slugify_medicine_name,
)

MAX_ADMIN_CSV_BYTES = 10 * 1024 * 1024


class AdminValidationError(ValueError):
    """Raised when admin input or CSV payload fails validation."""


class AdminConflictError(ValueError):
    """Raised on duplicate slugs, fingerprints, or Jan Aushadhi codes."""


class AdminNotFoundError(LookupError):
    """Raised when a target medicine record is missing."""


def _clean_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(value.strip().split())
    return cleaned or None


def _validate_http_url(url: str | None) -> str | None:
    cleaned = _clean_optional_str(url)
    if cleaned is None:
        return None
    lower = cleaned.lower()
    if not (lower.startswith("http://") or lower.startswith("https://")):
        raise AdminValidationError("Source URL must begin with http:// or https://.")
    return cleaned


def _select_current_price(prices: list[MedicinePrice]) -> MedicinePrice | None:
    active = [p for p in prices if p.verification_status != "deprecated"]
    if not active:
        return None
    current = [p for p in active if p.is_current]
    pool = current or active
    pool.sort(key=lambda p: (p.verified, p.last_updated), reverse=True)
    return pool[0]


def _serialize_ingredient_link(link: MedicineIngredient) -> MedicineIngredientResponse:
    ing = link.ingredient
    return MedicineIngredientResponse(
        ingredient_id=link.ingredient_id,
        ingredient_name=ing.ingredient_name if ing else "",
        normalized_name=ing.normalized_name if ing else "",
        ingredient_strength=link.ingredient_strength,
        strength_unit=link.strength_unit,
        raw_strength_text=link.raw_strength_text,
        display_order=link.display_order,
    )


def _describe_composition_issue(med: Medicine) -> str | None:
    links = list(med.ingredients or [])
    if not links:
        return "No active ingredients recorded."
    missing_strength = [
        link.ingredient.ingredient_name if link.ingredient else f"Ingredient #{link.ingredient_id}"
        for link in links
        if link.ingredient_strength is None or not link.strength_unit
    ]
    if not med.dosage_form:
        return "Missing dosage form for equivalence hashing."
    if missing_strength:
        return f"Missing numeric strength/unit on: {', '.join(missing_strength[:3])}."
    if med.composition_hash is None:
        return "Incomplete or unverified composition hash."
    return None


def _serialize_admin_medicine_row(med: Medicine) -> AdminMedicineRowResponse:
    sorted_links = sorted(med.ingredients or [], key=lambda l: (l.display_order or 0, l.id or 0))
    ing_responses = [_serialize_ingredient_link(link) for link in sorted_links]
    comp_parts = []
    for item in ing_responses:
        strength = item.raw_strength_text
        if not strength and item.ingredient_strength is not None:
            strength = f"{item.ingredient_strength}{item.strength_unit or ''}"
        comp_parts.append(f"{item.ingredient_name} ({strength})" if strength else item.ingredient_name)
    comp_summary = " + ".join(comp_parts) if comp_parts else None

    current_price_row = _select_current_price(list(med.prices or []))
    sorted_sources = sorted(list(med.sources or []), key=lambda s: s.imported_at, reverse=True)
    issue = _describe_composition_issue(med)

    return AdminMedicineRowResponse(
        id=med.id,
        brand_name=med.brand_name,
        slug=med.slug,
        category=med.category,
        jan_aushadhi_code=med.jan_aushadhi_code,
        manufacturer=ManufacturerResponse.model_validate(med.manufacturer) if med.manufacturer else None,
        manufacturer_name=med.manufacturer.name if med.manufacturer else None,
        dosage_form=med.dosage_form,
        strength=med.strength,
        route=med.route,
        pack_size=med.pack_size,
        pack_unit=med.pack_unit,
        pack_label=med.pack_label,
        is_discontinued=bool(med.is_discontinued),
        composition_summary=comp_summary,
        ingredients=ing_responses,
        current_price=MedicinePriceResponse.model_validate(current_price_row) if current_price_row else None,
        has_complete_composition=med.composition_hash is not None and len(ing_responses) > 0,
        composition_issue=issue,
        sources=[MedicineSourceResponse.model_validate(s) for s in sorted_sources],
        updated_at=med.updated_at,
    )


def _get_or_create_manufacturer(db: Session, name: str | None) -> tuple[int | None, str | None]:
    clean = _clean_optional_str(name)
    if clean is None:
        return None, None
    norm = normalize_text(clean)
    if not norm:
        return None, None
    existing = db.execute(select(Manufacturer).where(Manufacturer.normalized_name == norm)).scalar_one_or_none()
    if existing is not None:
        return existing.id, existing.normalized_name
    mfg = Manufacturer(name=clean[:255], normalized_name=norm[:255], country="India")
    db.add(mfg)
    db.flush()
    return mfg.id, mfg.normalized_name


def _get_or_create_ingredient(db: Session, name: str) -> Ingredient:
    norm = normalize_ingredient_name(name) or normalize_text(name)
    if not norm:
        raise AdminValidationError(f"Invalid active ingredient name: {name!r}.")
    existing = db.execute(select(Ingredient).where(Ingredient.normalized_name == norm)).scalar_one_or_none()
    if existing is not None:
        return existing
    display = " ".join(name.strip().split())[:255] or norm.title()[:255]
    ing = Ingredient(ingredient_name=display, normalized_name=norm[:255])
    db.add(ing)
    db.flush()
    return ing


def _allocate_unique_slug(db: Session, brand_name: str, suffix: str | None = None) -> str:
    candidate = slugify_medicine_name(brand_name, suffix)
    existing = db.execute(select(Medicine.id).where(Medicine.slug == candidate)).scalar_one_or_none()
    if existing is None:
        return candidate
    counter = 2
    while True:
        numbered = slugify_medicine_name(brand_name, f"{suffix}-{counter}" if suffix else str(counter))
        taken = db.execute(select(Medicine.id).where(Medicine.slug == numbered)).scalar_one_or_none()
        if taken is None:
            return numbered
        counter += 1


def _resolve_ingredients_payload(
    db: Session,
    items: list[AdminIngredientInput],
) -> list[tuple[Ingredient, Decimal | None, str | None, str | None]]:
    resolved: list[tuple[Ingredient, Decimal | None, str | None, str | None]] = []
    seen_ing_ids: set[int] = set()
    for item in items:
        clean_name = _clean_optional_str(item.ingredient_name)
        if not clean_name:
            raise AdminValidationError("Active ingredient name cannot be blank.")
        ing = _get_or_create_ingredient(db, clean_name)
        if ing.id in seen_ing_ids:
            raise AdminValidationError(f"Duplicate active ingredient in composition: {ing.ingredient_name}.")
        seen_ing_ids.add(ing.id)

        raw_strength = _clean_optional_str(item.raw_strength_text)
        s_val = item.ingredient_strength
        s_unit = _clean_optional_str(item.strength_unit)
        if raw_strength and (s_val is None or s_unit is None):
            parsed_val, parsed_unit = parse_strength_text(raw_strength)
            if s_val is None:
                s_val = parsed_val
            if s_unit is None:
                s_unit = parsed_unit
        if raw_strength is None and s_val is not None:
            val_str = format(s_val.normalize(), "f")
            if "." in val_str:
                val_str = val_str.rstrip("0").rstrip(".")
            raw_strength = f"{val_str}{s_unit or ''}"
        resolved.append((ing, s_val, s_unit, raw_strength))
    return resolved


def _compute_unit_price(effective_price: Decimal | None, pack_size: Decimal | None) -> Decimal | None:
    if effective_price is None or effective_price <= 0 or pack_size is None or pack_size <= 0:
        return None
    return (effective_price / pack_size).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def _validate_and_apply_price(
    db: Session,
    medicine: Medicine,
    price_req: AdminPriceUpdateRequest,
    *,
    admin_user: User,
    audit_action: str,
) -> MedicinePrice:
    source = _clean_optional_str(price_req.source)
    if not source:
        raise AdminValidationError("Price source is required.")
    source_url = _validate_http_url(price_req.source_url)
    source_ref = _clean_optional_str(price_req.source_reference)

    if price_req.mrp is None and price_req.selling_price is None and price_req.verification_status != "deprecated":
        raise AdminValidationError("Provide at least an MRP or selling price when updating medicine pricing.")

    effective = price_req.selling_price if (price_req.selling_price is not None and price_req.selling_price > 0) else price_req.mrp

    # Security rule: NEVER mark an unverified price as verified automatically.
    if price_req.verification_status == "verified" and not price_req.mark_verified:
        raise AdminValidationError(
            "Explicit admin verification confirmation (mark_verified=true) is required to mark a price as verified."
        )
    if price_req.mark_verified and price_req.verification_status != "verified":
        raise AdminValidationError("verification_status must be 'verified' when mark_verified is enabled.")
    if price_req.verification_status == "verified" and (effective is None or effective <= 0):
        raise AdminValidationError("A verified price requires a positive MRP or selling price.")

    is_verified = price_req.verification_status == "verified" and price_req.mark_verified is True
    effective_date = price_req.last_updated or datetime.now(timezone.utc)
    if effective_date.tzinfo is None:
        effective_date = effective_date.replace(tzinfo=timezone.utc)

    # Demote previous current price rows while retaining historical auditability
    db.execute(
        update(MedicinePrice)
        .where(MedicinePrice.medicine_id == medicine.id, MedicinePrice.is_current.is_(True))
        .values(is_current=False)
    )
    db.flush()

    unit_price = _compute_unit_price(effective, medicine.pack_size)
    new_price = MedicinePrice(
        medicine_id=medicine.id,
        mrp=price_req.mrp,
        selling_price=price_req.selling_price,
        price_per_unit=unit_price,
        currency=price_req.currency.strip().upper(),
        source=source[:200],
        source_url=source_url,
        source_reference=source_ref,
        verified=is_verified,
        verification_status=price_req.verification_status,
        is_current=True,
        last_updated=effective_date,
    )
    db.add(new_price)
    db.flush()

    existing_source = db.execute(
        select(MedicineSource).where(
            MedicineSource.medicine_id == medicine.id,
            MedicineSource.source_name == source[:200],
        )
    ).scalar_one_or_none()
    if existing_source is None:
        db.add(
            MedicineSource(
                medicine_id=medicine.id,
                source_name=source[:200],
                source_url=source_url,
                source_record_id=source_ref[:120] if source_ref else None,
                imported_at=effective_date,
            )
        )
    elif source_url and not existing_source.source_url:
        existing_source.source_url = source_url

    db.add(
        AuditLog(
            user_id=admin_user.id,
            entity_type="medicine_price",
            entity_id=medicine.id,
            action=audit_action,
            changes_payload={
                "price_id": new_price.id,
                "brand_name": medicine.brand_name,
                "mrp": str(new_price.mrp) if new_price.mrp is not None else None,
                "selling_price": str(new_price.selling_price) if new_price.selling_price is not None else None,
                "price_per_unit": str(new_price.price_per_unit) if new_price.price_per_unit is not None else None,
                "currency": new_price.currency,
                "source": new_price.source,
                "source_url": new_price.source_url,
                "verified": new_price.verified,
                "verification_status": new_price.verification_status,
                "last_updated": new_price.last_updated.isoformat(),
            },
        )
    )
    return new_price


def get_admin_overview(db: Session) -> AdminOverviewResponse:
    """Return real PostgreSQL catalog, data-quality, import-batch, and audit statistics."""
    med_stats = db.execute(
        select(
            func.count(Medicine.id),
            func.count(Medicine.id).filter(Medicine.category == "branded"),
            func.count(Medicine.id).filter(Medicine.category == "generic"),
            func.count(Medicine.id).filter(Medicine.category == "jan_aushadhi"),
            func.count(Medicine.id).filter(Medicine.is_discontinued.is_(True)),
            func.count(Medicine.id).filter(Medicine.composition_hash.is_(None)),
            func.count(Medicine.id).filter(Medicine.dosage_form.is_(None)),
            func.count(Medicine.id).filter(or_(Medicine.pack_size.is_(None), Medicine.pack_unit.is_(None))),
        )
    ).one()

    total_medicines = int(med_stats[0] or 0)
    branded_count = int(med_stats[1] or 0)
    generic_count = int(med_stats[2] or 0)
    jan_aushadhi_count = int(med_stats[3] or 0)
    discontinued_count = int(med_stats[4] or 0)
    missing_composition_count = int(med_stats[5] or 0)
    missing_dosage_form_count = int(med_stats[6] or 0)
    missing_pack_info_count = int(med_stats[7] or 0)

    total_manufacturers = int(db.execute(select(func.count(Manufacturer.id))).scalar_one() or 0)
    total_ingredients = int(db.execute(select(func.count(Ingredient.id))).scalar_one() or 0)

    price_stats = db.execute(
        select(
            func.count(MedicinePrice.id).filter(
                MedicinePrice.is_current.is_(True),
                MedicinePrice.verified.is_(True),
                MedicinePrice.verification_status == "verified",
            ),
            func.count(MedicinePrice.id).filter(
                MedicinePrice.is_current.is_(True),
                MedicinePrice.verification_status == "unverified",
            ),
            func.count(MedicinePrice.id).filter(
                MedicinePrice.is_current.is_(True),
                MedicinePrice.verification_status == "pending_review",
            ),
        )
    ).one()
    verified_prices_count = int(price_stats[0] or 0)
    unverified_prices_count = int(price_stats[1] or 0)
    pending_review_prices_count = int(price_stats[2] or 0)

    valid_price_exists = exists(
        select(MedicinePrice.id).where(
            MedicinePrice.medicine_id == Medicine.id,
            MedicinePrice.is_current.is_(True),
            MedicinePrice.verification_status != "deprecated",
            or_(MedicinePrice.mrp > 0, MedicinePrice.selling_price > 0),
        )
    )
    missing_price_count = int(
        db.execute(select(func.count(Medicine.id)).where(~valid_price_exists)).scalar_one() or 0
    )

    batches = list(
        db.execute(select(DataImportBatch).order_by(DataImportBatch.imported_at.desc(), DataImportBatch.id.desc()).limit(10))
        .scalars()
        .all()
    )

    audit_rows = list(
        db.execute(
            select(AuditLog)
            .options(selectinload(AuditLog.user))
            .where(AuditLog.entity_type != "medicine_comparison")
            .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
            .limit(15)
        )
        .scalars()
        .all()
    )

    return AdminOverviewResponse(
        total_medicines=total_medicines,
        branded_count=branded_count,
        generic_count=generic_count,
        jan_aushadhi_count=jan_aushadhi_count,
        discontinued_count=discontinued_count,
        total_manufacturers=total_manufacturers,
        total_ingredients=total_ingredients,
        missing_composition_count=missing_composition_count,
        missing_dosage_form_count=missing_dosage_form_count,
        missing_pack_info_count=missing_pack_info_count,
        verified_prices_count=verified_prices_count,
        unverified_prices_count=unverified_prices_count,
        pending_review_prices_count=pending_review_prices_count,
        missing_price_count=missing_price_count,
        recent_import_batches=[AdminDataImportBatchResponse.model_validate(b) for b in batches],
        recent_audit_logs=[
            AdminAuditLogResponse(
                id=a.id,
                user_id=a.user_id,
                user_email=a.user.email if a.user else None,
                entity_type=a.entity_type,
                entity_id=a.entity_id,
                action=a.action,
                changes_payload=a.changes_payload,
                created_at=a.created_at,
            )
            for a in audit_rows
        ],
    )


def list_admin_medicines(
    db: Session,
    *,
    q: str = "",
    category: str | None = None,
    quality_filter: str = "all",
    verification_status: str | None = None,
    source: str | None = None,
    page: int = 1,
    limit: int = 20,
) -> AdminMedicineListResponse:
    """Search, browse, and review data quality / price provenance across PostgreSQL medicines."""
    raw_q = q.strip()
    filters = []
    q_norm = normalize_text(raw_q)

    if raw_q:
        ing_norm = normalize_ingredient_name(raw_q)
        terms = [t for t in (q_norm, ing_norm) if t]
        match_clauses = [
            Medicine.normalized_brand_name.ilike(f"%{q_norm}%"),
            Medicine.jan_aushadhi_code == raw_q,
        ]
        if raw_q.isdigit():
            match_clauses.append(Medicine.id == int(raw_q))
        for term in dict.fromkeys(terms):
            match_clauses.append(Medicine.search_vector.op("@@")(func.plainto_tsquery("english", term)))
        filters.append(or_(*match_clauses))

    if category:
        filters.append(Medicine.category == category)

    if quality_filter == "missing_composition":
        filters.append(Medicine.composition_hash.is_(None))
    elif quality_filter == "missing_pack":
        filters.append(or_(Medicine.pack_size.is_(None), Medicine.pack_unit.is_(None)))
    elif quality_filter == "discontinued":
        filters.append(Medicine.is_discontinued.is_(True))
    elif quality_filter == "unverified_price":
        filters.append(
            exists(
                select(MedicinePrice.id).where(
                    MedicinePrice.medicine_id == Medicine.id,
                    MedicinePrice.is_current.is_(True),
                    MedicinePrice.verification_status == "unverified",
                )
            )
        )
    elif quality_filter == "pending_review_price":
        filters.append(
            exists(
                select(MedicinePrice.id).where(
                    MedicinePrice.medicine_id == Medicine.id,
                    MedicinePrice.is_current.is_(True),
                    MedicinePrice.verification_status == "pending_review",
                )
            )
        )
    elif quality_filter == "verified_price":
        filters.append(
            exists(
                select(MedicinePrice.id).where(
                    MedicinePrice.medicine_id == Medicine.id,
                    MedicinePrice.is_current.is_(True),
                    MedicinePrice.verified.is_(True),
                    MedicinePrice.verification_status == "verified",
                )
            )
        )
    elif quality_filter == "missing_price":
        filters.append(
            ~exists(
                select(MedicinePrice.id).where(
                    MedicinePrice.medicine_id == Medicine.id,
                    MedicinePrice.is_current.is_(True),
                    MedicinePrice.verification_status != "deprecated",
                    or_(MedicinePrice.mrp > 0, MedicinePrice.selling_price > 0),
                )
            )
        )

    if verification_status:
        filters.append(
            exists(
                select(MedicinePrice.id).where(
                    MedicinePrice.medicine_id == Medicine.id,
                    MedicinePrice.is_current.is_(True),
                    MedicinePrice.verification_status == verification_status,
                )
            )
        )

    clean_source = _clean_optional_str(source)
    if clean_source:
        filters.append(
            exists(
                select(MedicinePrice.id).where(
                    MedicinePrice.medicine_id == Medicine.id,
                    MedicinePrice.is_current.is_(True),
                    MedicinePrice.source.ilike(f"%{clean_source}%"),
                )
            )
        )

    total = int(db.execute(select(func.count(Medicine.id)).where(*filters)).scalar_one() or 0)

    if q_norm:
        order_expr = [
            case(
                (Medicine.normalized_brand_name == q_norm, 0),
                (Medicine.jan_aushadhi_code == raw_q, 0),
                (Medicine.normalized_brand_name.startswith(q_norm), 1),
                else_=2,
            ),
            Medicine.updated_at.desc(),
            Medicine.id.desc(),
        ]
    else:
        order_expr = [Medicine.updated_at.desc(), Medicine.id.desc()]

    offset = (page - 1) * limit
    stmt = (
        select(Medicine)
        .options(
            selectinload(Medicine.manufacturer),
            selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
            selectinload(Medicine.prices),
            selectinload(Medicine.sources),
        )
        .where(*filters)
        .order_by(*order_expr)
        .offset(offset)
        .limit(limit)
    )
    meds = list(db.execute(stmt).scalars().all())

    return AdminMedicineListResponse(
        query=raw_q,
        total=total,
        page=page,
        limit=limit,
        items=[_serialize_admin_medicine_row(med) for med in meds],
    )


def get_admin_medicine_detail(db: Session, medicine_id: int) -> AdminMedicineDetailResponse:
    stmt = (
        select(Medicine)
        .options(
            selectinload(Medicine.manufacturer),
            selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
            selectinload(Medicine.prices),
            selectinload(Medicine.sources),
        )
        .where(Medicine.id == medicine_id)
    )
    med = db.execute(stmt).scalar_one_or_none()
    if med is None:
        raise AdminNotFoundError(f"Medicine with id={medicine_id} was not found.")

    row = _serialize_admin_medicine_row(med)
    sorted_prices = sorted(
        list(med.prices or []),
        key=lambda p: (p.is_current, p.verified, p.last_updated),
        reverse=True,
    )
    return AdminMedicineDetailResponse(
        **row.model_dump(),
        prices=[MedicinePriceResponse.model_validate(p) for p in sorted_prices],
        created_at=med.created_at,
    )


def create_admin_medicine(
    db: Session,
    payload: AdminMedicineCreateRequest,
    *,
    admin_user: User,
) -> AdminMedicineDetailResponse:
    """Create a validated medicine record with composition hashing, duplicate protection, and auditing."""
    brand_name = _clean_optional_str(payload.brand_name)
    if not brand_name:
        raise AdminValidationError("Brand name is required.")
    norm_brand = normalize_text(brand_name)

    ja_code = _clean_optional_str(payload.jan_aushadhi_code)
    if ja_code:
        dup_ja = db.execute(select(Medicine.id).where(Medicine.jan_aushadhi_code == ja_code)).scalar_one_or_none()
        if dup_ja is not None:
            raise AdminConflictError(f"Jan Aushadhi code '{ja_code}' already exists (medicine id={dup_ja}).")

    mfg_id, mfg_norm = _get_or_create_manufacturer(db, payload.manufacturer_name)
    dosage_form = normalize_dosage_form(payload.dosage_form) or _clean_optional_str(payload.dosage_form)
    route = _clean_optional_str(payload.route) or infer_route_from_dosage_form(dosage_form)
    pack_unit = _clean_optional_str(payload.pack_unit)
    pack_label = _clean_optional_str(payload.pack_label)
    if pack_label is None and payload.pack_size is not None and pack_unit:
        qty_str = str(int(payload.pack_size)) if payload.pack_size == int(payload.pack_size) else str(payload.pack_size)
        pack_label = f"{qty_str} {pack_unit}"

    resolved_ings = _resolve_ingredients_payload(db, payload.ingredients)
    comp_hash = compute_composition_hash(
        dosage_form,
        route,
        [(ing.id, s_val, s_unit) for ing, s_val, s_unit, _ in resolved_ings],
    )
    fingerprint = compute_import_fingerprint(
        category=payload.category,
        jan_aushadhi_code=ja_code,
        normalized_brand_name=norm_brand,
        manufacturer_normalized_name=mfg_norm,
        dosage_form=dosage_form,
        pack_label=pack_label,
        composition_hash=comp_hash,
    )
    existing_fp = db.execute(select(Medicine.id).where(Medicine.import_fingerprint == fingerprint)).scalar_one_or_none()
    if existing_fp is not None:
        raise AdminConflictError(f"An identical medicine record already exists (medicine id={existing_fp}).")

    med = Medicine(
        brand_name=brand_name[:350],
        normalized_brand_name=norm_brand[:350],
        slug=_allocate_unique_slug(db, brand_name, ja_code),
        category=payload.category,
        jan_aushadhi_code=ja_code,
        manufacturer_id=mfg_id,
        dosage_form=dosage_form,
        strength=format_medicine_strength(raw_s for _, _, _, raw_s in resolved_ings),
        route=route,
        pack_size=payload.pack_size,
        pack_unit=pack_unit,
        pack_label=pack_label,
        composition_hash=comp_hash,
        import_fingerprint=fingerprint,
        is_discontinued=bool(payload.is_discontinued),
    )
    db.add(med)
    db.flush()

    for order_idx, (ing, s_val, s_unit, raw_s) in enumerate(resolved_ings, start=1):
        db.add(
            MedicineIngredient(
                medicine_id=med.id,
                ingredient_id=ing.id,
                ingredient_strength=s_val,
                strength_unit=s_unit,
                raw_strength_text=raw_s,
                display_order=order_idx,
            )
        )
    db.flush()

    if payload.initial_price is not None:
        _validate_and_apply_price(
            db,
            med,
            payload.initial_price,
            admin_user=admin_user,
            audit_action="initial_price_recorded",
        )

    refresh_medicine_search_vector(db, med.id)
    db.add(
        AuditLog(
            user_id=admin_user.id,
            entity_type="medicine",
            entity_id=med.id,
            action="medicine_created",
            changes_payload={
                "brand_name": med.brand_name,
                "category": med.category,
                "dosage_form": med.dosage_form,
                "strength": med.strength,
                "composition_complete": med.composition_hash is not None,
            },
        )
    )
    db.commit()
    return get_admin_medicine_detail(db, med.id)


def update_admin_medicine(
    db: Session,
    medicine_id: int,
    payload: AdminMedicineUpdateRequest,
    *,
    admin_user: User,
) -> AdminMedicineDetailResponse:
    """Update medicine metadata/composition, recompute hashes & search vector, and audit the edit."""
    med = db.execute(
        select(Medicine)
        .options(
            selectinload(Medicine.manufacturer),
            selectinload(Medicine.ingredients).selectinload(MedicineIngredient.ingredient),
            selectinload(Medicine.prices),
        )
        .where(Medicine.id == medicine_id)
    ).scalar_one_or_none()
    if med is None:
        raise AdminNotFoundError(f"Medicine with id={medicine_id} was not found.")

    before_snapshot = {
        "brand_name": med.brand_name,
        "category": med.category,
        "dosage_form": med.dosage_form,
        "strength": med.strength,
        "pack_size": str(med.pack_size) if med.pack_size is not None else None,
        "pack_unit": med.pack_unit,
        "is_discontinued": med.is_discontinued,
    }

    brand_name = _clean_optional_str(payload.brand_name)
    if not brand_name:
        raise AdminValidationError("Brand name is required.")
    norm_brand = normalize_text(brand_name)

    ja_code = _clean_optional_str(payload.jan_aushadhi_code)
    if ja_code:
        dup_ja = db.execute(
            select(Medicine.id).where(Medicine.jan_aushadhi_code == ja_code, Medicine.id != medicine_id)
        ).scalar_one_or_none()
        if dup_ja is not None:
            raise AdminConflictError(f"Jan Aushadhi code '{ja_code}' already belongs to medicine id={dup_ja}.")

    mfg_id, mfg_norm = _get_or_create_manufacturer(db, payload.manufacturer_name)
    dosage_form = normalize_dosage_form(payload.dosage_form) or _clean_optional_str(payload.dosage_form)
    route = _clean_optional_str(payload.route) or infer_route_from_dosage_form(dosage_form)
    pack_unit = _clean_optional_str(payload.pack_unit)
    pack_label = _clean_optional_str(payload.pack_label)
    if pack_label is None and payload.pack_size is not None and pack_unit:
        qty_str = str(int(payload.pack_size)) if payload.pack_size == int(payload.pack_size) else str(payload.pack_size)
        pack_label = f"{qty_str} {pack_unit}"

    resolved_ings = _resolve_ingredients_payload(db, payload.ingredients)
    comp_hash = compute_composition_hash(
        dosage_form,
        route,
        [(ing.id, s_val, s_unit) for ing, s_val, s_unit, _ in resolved_ings],
    )
    fingerprint = compute_import_fingerprint(
        category=payload.category,
        jan_aushadhi_code=ja_code,
        normalized_brand_name=norm_brand,
        manufacturer_normalized_name=mfg_norm,
        dosage_form=dosage_form,
        pack_label=pack_label,
        composition_hash=comp_hash,
    )
    dup_fp = db.execute(
        select(Medicine.id).where(Medicine.import_fingerprint == fingerprint, Medicine.id != medicine_id)
    ).scalar_one_or_none()
    if dup_fp is not None:
        raise AdminConflictError(f"Another medicine with the same composition/pack fingerprint already exists (id={dup_fp}).")

    med.brand_name = brand_name[:350]
    med.normalized_brand_name = norm_brand[:350]
    med.category = payload.category
    med.jan_aushadhi_code = ja_code
    med.manufacturer_id = mfg_id
    med.dosage_form = dosage_form
    med.strength = format_medicine_strength(raw_s for _, _, _, raw_s in resolved_ings)
    med.route = route
    med.pack_size = payload.pack_size
    med.pack_unit = pack_unit
    med.pack_label = pack_label
    med.composition_hash = comp_hash
    med.import_fingerprint = fingerprint
    med.is_discontinued = bool(payload.is_discontinued)

    # Replace medicine_ingredients cleanly
    med.ingredients.clear()
    db.flush()
    for order_idx, (ing, s_val, s_unit, raw_s) in enumerate(resolved_ings, start=1):
        db.add(
            MedicineIngredient(
                medicine_id=med.id,
                ingredient_id=ing.id,
                ingredient_strength=s_val,
                strength_unit=s_unit,
                raw_strength_text=raw_s,
                display_order=order_idx,
            )
        )
    db.flush()

    # Keep current price unit price synchronized if pack_size changed
    current_price = _select_current_price(list(med.prices or []))
    if current_price is not None and current_price.is_current:
        eff = current_price.selling_price if (current_price.selling_price and current_price.selling_price > 0) else current_price.mrp
        current_price.price_per_unit = _compute_unit_price(eff, med.pack_size)

    refresh_medicine_search_vector(db, med.id)
    db.add(
        AuditLog(
            user_id=admin_user.id,
            entity_type="medicine",
            entity_id=med.id,
            action="medicine_updated",
            changes_payload={
                "before": before_snapshot,
                "after": {
                    "brand_name": med.brand_name,
                    "category": med.category,
                    "dosage_form": med.dosage_form,
                    "strength": med.strength,
                    "pack_size": str(med.pack_size) if med.pack_size is not None else None,
                    "pack_unit": med.pack_unit,
                    "is_discontinued": med.is_discontinued,
                    "composition_complete": med.composition_hash is not None,
                },
            },
        )
    )
    db.commit()
    return get_admin_medicine_detail(db, med.id)


def update_admin_medicine_price(
    db: Session,
    medicine_id: int,
    payload: AdminPriceUpdateRequest,
    *,
    admin_user: User,
) -> AdminMedicineDetailResponse:
    """Update a medicine's current price with provenance/date without auto-verifying unverified data."""
    med = db.execute(select(Medicine).where(Medicine.id == medicine_id)).scalar_one_or_none()
    if med is None:
        raise AdminNotFoundError(f"Medicine with id={medicine_id} was not found.")

    _validate_and_apply_price(
        db,
        med,
        payload,
        admin_user=admin_user,
        audit_action="price_updated",
    )
    db.commit()
    return get_admin_medicine_detail(db, med.id)


def _parse_csv_decimal(raw: str | None) -> Decimal | None:
    if not raw:
        return None
    cleaned = raw.strip().replace(",", "")
    if not cleaned:
        return None
    try:
        dec = Decimal(cleaned)
        if not dec.is_finite() or dec < 0:
            return None
        return dec
    except InvalidOperation:
        return None


def import_admin_csv_dataset(
    db: Session,
    *,
    file_bytes: bytes,
    filename: str,
    dataset_format: ImportDatasetFormatLiteral,
    source_name: str,
    source_url: str | None,
    licence: str | None,
    admin_user: User,
) -> AdminDatasetImportResponse:
    """
    Validate and import an uploaded CSV dataset with duplicate protection and audit trail.
    Uploaded dataset prices ALWAYS remain unverified ('pending_review', verified=False)
    until explicitly verified by an admin.
    """
    clean_source = _clean_optional_str(source_name)
    if not clean_source:
        raise AdminValidationError("Source name is required for dataset imports.")
    clean_url = _validate_http_url(source_url)
    clean_licence = _clean_optional_str(licence)

    if not filename.lower().endswith(".csv"):
        raise AdminValidationError("Only .csv files are supported for dataset import.")
    if not file_bytes:
        raise AdminValidationError("Uploaded CSV file is empty.")
    if len(file_bytes) > MAX_ADMIN_CSV_BYTES:
        raise AdminValidationError(f"CSV file exceeds maximum size limit of {MAX_ADMIN_CSV_BYTES // (1024 * 1024)} MB.")

    try:
        decoded = file_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise AdminValidationError("CSV file must be UTF-8 encoded text.") from exc

    reader = csv.DictReader(io.StringIO(decoded))
    raw_fieldnames = reader.fieldnames or []
    reader.fieldnames = [f.strip() if f else "" for f in raw_fieldnames]
    fieldnames = [f for f in reader.fieldnames if f]
    if not fieldnames:
        raise AdminValidationError("CSV file is missing a header row.")

    field_set = set(fieldnames)
    if dataset_format == "jan_aushadhi_pmbi":
        missing = [c for c in ("ja_code", "name") if c not in field_set]
        if missing:
            raise AdminValidationError(f"PMBI Jan Aushadhi CSV missing required column(s): {', '.join(missing)}.")
    else:
        if "name" not in field_set:
            raise AdminValidationError("Indian Medicine Catalog CSV missing required 'name' column.")
        if not any(col in field_set for col in ("price(₹)", "mrp", "short_composition1")):
            raise AdminValidationError(
                "Indian Medicine Catalog CSV must include at least 'price(₹)'/'mrp' or 'short_composition1'."
            )

    rows = list(reader)
    if not rows:
        raise AdminValidationError("CSV file contains headers but zero data rows.")

    now = datetime.now(timezone.utc)
    batch = DataImportBatch(
        source_name=clean_source[:200],
        file_name=filename[:300],
        records_total=len(rows),
        records_inserted=0,
        records_skipped=0,
        status="running",
        imported_by=admin_user.id,
        imported_at=now,
    )
    db.add(batch)
    db.flush()

    duplicate_count = 0
    invalid_row_count = 0
    sample_errors: list[str] = []
    inserted_ids: list[int] = []
    seen_fingerprints_in_file: set[str] = set()
    seen_ja_codes_in_file: set[str] = set()

    for row_idx, row in enumerate(rows, start=2):
        if dataset_format == "jan_aushadhi_pmbi":
            ja_code = _clean_optional_str(row.get("ja_code"))
            brand_name = _clean_optional_str(row.get("name"))
            if not ja_code or not brand_name:
                invalid_row_count += 1
                if len(sample_errors) < 10:
                    sample_errors.append(f"Row {row_idx}: missing 'ja_code' or 'name'.")
                continue

            if ja_code in seen_ja_codes_in_file or (
                db.execute(select(Medicine.id).where(Medicine.jan_aushadhi_code == ja_code)).scalar_one_or_none() is not None
            ):
                duplicate_count += 1
                continue

            comp_raw = _clean_optional_str(row.get("composition")) or ""
            form_raw = _clean_optional_str(row.get("form")) or ""
            pack_qty = _parse_csv_decimal(row.get("pack_qty"))
            mrp = _parse_csv_decimal(row.get("mrp_inr") or row.get("mrp"))
            raw_price_cell = _clean_optional_str(row.get("mrp_inr") or row.get("mrp"))
            if raw_price_cell is not None and (mrp is None or not mrp.is_finite()):
                invalid_row_count += 1
                if len(sample_errors) < 10:
                    sample_errors.append(f"Row {row_idx}: invalid price value '{raw_price_cell}'.")
                continue
            dosage_form = _detect_pmbi_dosage_form(brand_name, form_raw, comp_raw)
            route = infer_route_from_dosage_form(dosage_form)
            pack_unit = _infer_pmbi_pack_unit(dosage_form)
            pack_label = (
                f"{int(pack_qty) if pack_qty and pack_qty == int(pack_qty) else pack_qty} {pack_unit}"
                if pack_qty and pack_unit
                else None
            )

            parsed_ings: list[tuple[Ingredient, Decimal | None, str | None, str | None]] = []
            seen_ing_ids: set[int] = set()
            for part in comp_raw.split("|"):
                pieces = [p.strip() for p in part.split(":") if p.strip()]
                if not pieces:
                    continue
                ing = _get_or_create_ingredient(db, pieces[0])
                if ing.id in seen_ing_ids:
                    continue
                seen_ing_ids.add(ing.id)
                raw_s = pieces[1] if len(pieces) > 1 else None
                s_val, s_unit = parse_strength_text(raw_s)
                parsed_ings.append((ing, s_val, s_unit, raw_s))

            comp_hash = compute_composition_hash(
                dosage_form,
                route,
                [(ing.id, s_val, s_unit) for ing, s_val, s_unit, _ in parsed_ings],
            )
            norm_brand = normalize_text(brand_name)
            fingerprint = compute_import_fingerprint(
                category="jan_aushadhi",
                jan_aushadhi_code=ja_code,
                normalized_brand_name=norm_brand,
                manufacturer_normalized_name=None,
                dosage_form=dosage_form,
                pack_label=pack_label,
                composition_hash=comp_hash,
            )
            if fingerprint in seen_fingerprints_in_file or (
                db.execute(select(Medicine.id).where(Medicine.import_fingerprint == fingerprint)).scalar_one_or_none()
                is not None
            ):
                duplicate_count += 1
                continue

            seen_fingerprints_in_file.add(fingerprint)
            seen_ja_codes_in_file.add(ja_code)
            category = "jan_aushadhi"
            mfg_id = None
            is_discontinued = False
            source_ref = f"PMBI Drug Code #{ja_code}"
            source_rec_id = ja_code
            slug_suffix = ja_code
        else:
            brand_name = _clean_optional_str(row.get("name"))
            if not brand_name:
                invalid_row_count += 1
                if len(sample_errors) < 10:
                    sample_errors.append(f"Row {row_idx}: missing 'name'.")
                continue

            ja_code = None
            pack_label = _clean_optional_str(row.get("pack_size_label"))
            norm_brand = normalize_text(brand_name)
            mrp = _parse_csv_decimal(row.get("price(₹)") or row.get("mrp"))
            raw_price_cell = _clean_optional_str(row.get("price(₹)") or row.get("mrp"))
            if raw_price_cell is not None and (mrp is None or not mrp.is_finite()):
                invalid_row_count += 1
                if len(sample_errors) < 10:
                    sample_errors.append(f"Row {row_idx}: invalid price value '{raw_price_cell}'.")
                continue
            is_discontinued = (row.get("Is_discontinued") or "").strip().upper() == "TRUE"
            mfg_name = _clean_optional_str(row.get("manufacturer_name"))
            mfg_id, mfg_norm = _get_or_create_manufacturer(db, mfg_name)

            pack_size, pack_unit, dosage_form = parse_pack_size_label(pack_label)
            if not dosage_form:
                dosage_form = normalize_dosage_form(brand_name)
            route = infer_route_from_dosage_form(dosage_form)
            pack_qty = pack_size

            parsed_ings = []
            seen_ing_ids = set()
            ing_norm_list: list[str] = []
            for col in ("short_composition1", "short_composition2"):
                parsed = parse_composition_segment(row.get(col))
                if not parsed:
                    continue
                ing_raw_name, s_val, s_unit, raw_s = parsed
                ing = _get_or_create_ingredient(db, ing_raw_name)
                if ing.id in seen_ing_ids:
                    continue
                seen_ing_ids.add(ing.id)
                ing_norm_list.append(ing.normalized_name)
                parsed_ings.append((ing, s_val, s_unit, raw_s))

            comp_hash = compute_composition_hash(
                dosage_form,
                route,
                [(ing.id, s_val, s_unit) for ing, s_val, s_unit, _ in parsed_ings],
            )
            category = _classify_indian_medicine_category(brand_name, mfg_name or "", ing_norm_list)
            fingerprint = compute_import_fingerprint(
                category=category,
                jan_aushadhi_code=None,
                normalized_brand_name=norm_brand,
                manufacturer_normalized_name=mfg_norm,
                dosage_form=dosage_form,
                pack_label=pack_label,
                composition_hash=comp_hash,
            )
            if fingerprint in seen_fingerprints_in_file or (
                db.execute(select(Medicine.id).where(Medicine.import_fingerprint == fingerprint)).scalar_one_or_none()
                is not None
            ):
                duplicate_count += 1
                continue

            seen_fingerprints_in_file.add(fingerprint)
            catalog_id = _clean_optional_str(row.get("id"))
            source_ref = f"Catalog ID {catalog_id or row_idx}"
            source_rec_id = catalog_id
            slug_suffix = catalog_id

        med = Medicine(
            brand_name=brand_name[:350],
            normalized_brand_name=norm_brand[:350],
            slug=_allocate_unique_slug(db, brand_name, slug_suffix),
            category=category,
            jan_aushadhi_code=ja_code,
            manufacturer_id=mfg_id,
            dosage_form=dosage_form,
            strength=format_medicine_strength(raw_s for _, _, _, raw_s in parsed_ings),
            route=route,
            pack_size=pack_qty,
            pack_unit=pack_unit,
            pack_label=pack_label,
            composition_hash=comp_hash,
            import_fingerprint=fingerprint,
            is_discontinued=is_discontinued,
        )
        db.add(med)
        db.flush()
        inserted_ids.append(med.id)

        for idx, (ing, s_val, s_unit, raw_s) in enumerate(parsed_ings, start=1):
            db.add(
                MedicineIngredient(
                    medicine_id=med.id,
                    ingredient_id=ing.id,
                    ingredient_strength=s_val,
                    strength_unit=s_unit,
                    raw_strength_text=raw_s,
                    display_order=idx,
                )
            )

        # Security requirement: Never automatically mark newly imported prices as verified.
        db.add(
            MedicinePrice(
                medicine_id=med.id,
                mrp=mrp,
                selling_price=None,
                price_per_unit=_compute_unit_price(mrp, pack_qty),
                currency="INR",
                source=clean_source[:200],
                source_url=clean_url,
                source_reference=source_ref,
                verified=False,
                verification_status="pending_review",
                is_current=True,
                last_updated=now,
            )
        )
        db.add(
            MedicineSource(
                medicine_id=med.id,
                source_name=clean_source[:200],
                source_url=clean_url,
                licence=clean_licence,
                source_record_id=source_rec_id[:120] if source_rec_id else None,
                import_batch_id=batch.id,
                imported_at=now,
            )
        )

    for med_id in inserted_ids:
        refresh_medicine_search_vector(db, med_id)

    batch.records_inserted = len(inserted_ids)
    batch.records_skipped = duplicate_count + invalid_row_count
    batch.status = "completed"
    db.flush()

    db.add(
        AuditLog(
            user_id=admin_user.id,
            entity_type="data_import_batch",
            entity_id=batch.id,
            action="dataset_imported",
            changes_payload={
                "file_name": batch.file_name,
                "dataset_format": dataset_format,
                "source_name": batch.source_name,
                "records_total": batch.records_total,
                "records_inserted": batch.records_inserted,
                "duplicate_count": duplicate_count,
                "invalid_row_count": invalid_row_count,
                "prices_verification_status": "pending_review",
            },
        )
    )
    db.commit()
    db.refresh(batch)

    return AdminDatasetImportResponse(
        batch=AdminDataImportBatchResponse.model_validate(batch),
        dataset_format=dataset_format,
        duplicate_count=duplicate_count,
        invalid_row_count=invalid_row_count,
        prices_verification_status="pending_review",
        sample_errors=sample_errors,
    )


def list_admin_import_batches(db: Session, *, limit: int = 25) -> AdminImportHistoryResponse:
    rows = list(
        db.execute(
            select(DataImportBatch)
            .order_by(DataImportBatch.imported_at.desc(), DataImportBatch.id.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    return AdminImportHistoryResponse(
        batches=[AdminDataImportBatchResponse.model_validate(b) for b in rows]
    )

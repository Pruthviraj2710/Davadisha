from __future__ import annotations

from threading import Lock
import time
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, defer, joinedload

from app.core.database import engine, get_read_db
from app.models.medicine import Ingredient, Medicine, MedicineIngredient, MedicinePrice
from app.schemas.medicine import (
    CategoriesResponse,
    ExcludedCandidateResponse,
    ManufacturerResponse,
    MedicineAlternativesResponse,
    MedicineDetailResponse,
    MedicineIngredientResponse,
    MedicinePriceResponse,
    MedicineSearchResponse,
    MedicineSourceResponse,
    MedicineSuggestionsResponse,
    MedicineSummaryResponse,
    PopularCategoryResponse,
)
from app.services.medicine_matcher import MedicineEquivalenceMatcher
from app.services.medicine_suggestions import get_medicine_suggestions, get_spelling_suggestions
from app.services.price_comparator import compare_prices, fetch_selected_current_prices
from app.utils.normalization import normalize_ingredient_name, normalize_text

router = APIRouter(prefix="/medicines", tags=["medicines"])

_CATEGORIES_CACHE_TTL_SECONDS = 120.0
_categories_cache_lock = Lock()
_categories_cache_value: CategoriesResponse | None = None
_categories_cache_expires_at: float = 0.0

POPULAR_CATEGORY_DEFINITIONS: list[tuple[str, str, str, str]] = [
    ("paracetamol", "Pain & Fever (Paracetamol)", "paracetamol", "Analgesics and antipyretics across strengths and forms."),
    ("metformin", "Diabetes Care (Metformin)", "metformin", "Oral antidiabetic tablets and sustained-release formulations."),
    ("atorvastatin", "Cholesterol & Heart (Atorvastatin)", "atorvastatin", "Lipid-lowering statins and cardiac combinations."),
    ("pantoprazole", "Gastric & Acidity (Pantoprazole)", "pantoprazole", "Proton pump inhibitors for acid reflux and gastritis."),
]


def _serialize_ingredient(link: MedicineIngredient) -> MedicineIngredientResponse:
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


def _select_current_price_row(prices: list[MedicinePrice]) -> MedicinePrice | None:
    active = [p for p in prices if p.verification_status != "deprecated"]
    if not active:
        return None
    current = [p for p in active if p.is_current]
    pool = current or active
    pool.sort(key=lambda p: (p.verified, p.last_updated), reverse=True)
    return pool[0]


def _format_composition_summary(ingredients: list[MedicineIngredientResponse]) -> str | None:
    if not ingredients:
        return None
    parts: list[str] = []
    for item in ingredients:
        strength = item.raw_strength_text
        if not strength and item.ingredient_strength is not None:
            strength = f"{item.ingredient_strength}{item.strength_unit or ''}"
        parts.append(f"{item.ingredient_name} ({strength})" if strength else item.ingredient_name)
    return " + ".join(parts)


def _serialize_summary(med: Medicine) -> MedicineSummaryResponse:
    sorted_links = sorted(med.ingredients or [], key=lambda l: (l.display_order or 0, l.id or 0))
    ing_responses = [_serialize_ingredient(link) for link in sorted_links]
    current_price_row = _select_current_price_row(list(med.prices or []))

    return MedicineSummaryResponse(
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
        composition_summary=_format_composition_summary(ing_responses),
        ingredients=ing_responses,
        current_price=MedicinePriceResponse.model_validate(current_price_row) if current_price_row else None,
    )


@router.get("/categories", response_model=CategoriesResponse)
def get_popular_categories(db: Session = Depends(get_read_db)) -> CategoriesResponse:
    """Return real database-backed popular ingredient categories with exact record counts."""
    global _categories_cache_expires_at, _categories_cache_value
    use_cache = db.get_bind() is engine
    now = time.monotonic()
    if use_cache:
        with _categories_cache_lock:
            if _categories_cache_value is not None and now < _categories_cache_expires_at:
                return _categories_cache_value

    target_names = [item[0] for item in POPULAR_CATEGORY_DEFINITIONS]
    rows = db.execute(
        select(Ingredient.normalized_name, func.count(MedicineIngredient.medicine_id))
        .join(MedicineIngredient, MedicineIngredient.ingredient_id == Ingredient.id)
        .where(Ingredient.normalized_name.in_(target_names))
        .group_by(Ingredient.normalized_name)
    ).all()
    counts = {norm: int(cnt) for norm, cnt in rows}

    categories = [
        PopularCategoryResponse(
            slug=slug,
            label=label,
            query=query,
            description=description,
            medicine_count=counts.get(slug, 0),
        )
        for slug, label, query, description in POPULAR_CATEGORY_DEFINITIONS
    ]
    response = CategoriesResponse(categories=categories)
    if use_cache:
        with _categories_cache_lock:
            _categories_cache_value = response
            _categories_cache_expires_at = time.monotonic() + _CATEGORIES_CACHE_TTL_SECONDS
    return response


@router.get("/suggestions", response_model=MedicineSuggestionsResponse)
def suggest_medicines(
    q: str = Query("", max_length=200, description="Partial medicine brand name, active ingredient, or PMBI code"),
    limit: int = Query(8, ge=1, le=50, description="Maximum number of suggestions to return (capped at 8)"),
    db: Session = Depends(get_read_db),
) -> MedicineSuggestionsResponse:
    """Return up to 8 lightweight autocomplete and spelling suggestions from PostgreSQL."""
    return get_medicine_suggestions(db, q=q, limit=limit)


@router.get("/search", response_model=MedicineSearchResponse)
def search_medicines(
    q: str = Query("", max_length=200, description="Medicine brand name, active ingredient, or PMBI code"),
    category: Literal["branded", "generic", "jan_aushadhi"] | None = Query(None),
    dosage_form: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_read_db),
) -> MedicineSearchResponse:
    """Search PostgreSQL medicine records by brand name, Jan Aushadhi code, or active ingredient."""
    raw_q = q.strip()
    clean_dosage = dosage_form.strip() if dosage_form else None
    if not raw_q and not category and not clean_dosage:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide a search query (q) or at least one filter (category, dosage_form).",
        )

    filters = []
    q_norm = normalize_text(raw_q)
    if raw_q:
        ing_norm = normalize_ingredient_name(raw_q)
        terms = [q_norm]
        if ing_norm and ing_norm != q_norm:
            terms.append(ing_norm)

        ts_queries = [func.plainto_tsquery("english", term) for term in terms if term]
        match_clauses = [
            Medicine.normalized_brand_name.ilike(f"%{q_norm}%"),
            Medicine.jan_aushadhi_code == raw_q,
        ]
        for tsq in ts_queries:
            match_clauses.append(Medicine.search_vector.op("@@")(tsq))
        filters.append(or_(*match_clauses))

    if category:
        filters.append(Medicine.category == category)
    if clean_dosage:
        filters.append(func.lower(Medicine.dosage_form) == clean_dosage.lower())

    if q_norm:
        relevance_rank = case(
            (Medicine.normalized_brand_name == q_norm, 0),
            (Medicine.jan_aushadhi_code == raw_q, 0),
            (Medicine.normalized_brand_name.startswith(q_norm), 1),
            (Medicine.normalized_brand_name.ilike(f"%{q_norm}%"), 2),
            else_=3,
        )
    else:
        relevance_rank = case((Medicine.is_discontinued.is_(False), 0), else_=1)

    offset = (page - 1) * limit
    id_page_stmt = (
        select(Medicine.id, func.count(Medicine.id).over().label("_total_count"))
        .where(*filters)
        .order_by(relevance_rank, Medicine.is_discontinued.asc(), Medicine.brand_name.asc(), Medicine.id.asc())
        .offset(offset)
        .limit(limit)
    )
    id_rows = db.execute(id_page_stmt).all()

    if id_rows:
        total = int(id_rows[0]._total_count)
        paged_ids = [int(row.id) for row in id_rows]
        items_stmt = (
            select(Medicine)
            .options(
                defer(Medicine.search_vector),
                joinedload(Medicine.manufacturer),
                joinedload(Medicine.ingredients).joinedload(MedicineIngredient.ingredient),
                joinedload(Medicine.prices),
            )
            .where(Medicine.id.in_(paged_ids))
        )
        meds_by_id = {med.id: med for med in db.execute(items_stmt).unique().scalars().all()}
        medicines = [meds_by_id[mid] for mid in paged_ids if mid in meds_by_id]
    else:
        medicines = []
        if page == 1:
            total = 0
        else:
            total_stmt = select(func.count(Medicine.id)).where(*filters)
            total = int(db.execute(total_stmt).scalar_one())

    did_you_mean = []
    if raw_q and total == 0 and len(q_norm) >= 3:
        did_you_mean = get_spelling_suggestions(db, raw_q, limit=5)

    return MedicineSearchResponse(
        query=raw_q,
        total=total,
        page=page,
        limit=limit,
        items=[_serialize_summary(med) for med in medicines],
        did_you_mean=did_you_mean,
    )


@router.get("/{medicine_id}", response_model=MedicineDetailResponse)
def get_medicine_detail(
    medicine_id: int = Path(..., ge=1),
    db: Session = Depends(get_read_db),
) -> MedicineDetailResponse:
    """Retrieve full medicine details including composition, manufacturer, verified prices, and sources."""
    stmt = (
        select(Medicine)
        .options(
            defer(Medicine.search_vector),
            joinedload(Medicine.manufacturer),
            joinedload(Medicine.ingredients).joinedload(MedicineIngredient.ingredient),
            joinedload(Medicine.prices),
            joinedload(Medicine.sources),
        )
        .where(Medicine.id == medicine_id)
    )
    med = db.execute(stmt).unique().scalar_one_or_none()
    if med is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Medicine with id={medicine_id} was not found.",
        )

    summary = _serialize_summary(med)
    sorted_prices = sorted(
        list(med.prices or []),
        key=lambda p: (p.is_current, p.verified, p.last_updated),
        reverse=True,
    )
    sorted_sources = sorted(
        list(med.sources or []),
        key=lambda s: s.imported_at,
        reverse=True,
    )

    return MedicineDetailResponse(
        **summary.model_dump(),
        prices=[MedicinePriceResponse.model_validate(p) for p in sorted_prices],
        sources=[MedicineSourceResponse.model_validate(s) for s in sorted_sources],
        created_at=med.created_at,
        updated_at=med.updated_at,
    )


@router.get("/{medicine_id}/alternatives", response_model=MedicineAlternativesResponse)
@router.get("/{medicine_id}/compare", response_model=MedicineAlternativesResponse, include_in_schema=False)
def get_medicine_alternatives(
    medicine_id: int = Path(..., ge=1),
    include_discontinued: bool = Query(False),
    limit_per_group: int = Query(10, ge=1, le=100),
    offset: int = Query(0, ge=0, le=500),
    include_non_exact: bool = Query(True),
    db: Session = Depends(get_read_db),
) -> MedicineAlternativesResponse:
    """Return relevance-filtered equivalents and unit-price comparisons from PostgreSQL."""
    ref_stmt = (
        select(Medicine)
        .options(*MedicineEquivalenceMatcher._medicine_load_options(include_prices=True))
        .where(Medicine.id == medicine_id)
    )
    reference = db.execute(ref_stmt).unique().scalar_one_or_none()
    if reference is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Medicine with id={medicine_id} was not found.",
        )

    matcher = MedicineEquivalenceMatcher(db)
    match_result = matcher.find_equivalents_for_medicine(
        reference,
        include_discontinued=include_discontinued,
        limit_per_group=limit_per_group,
        offset=offset,
        include_non_exact=include_non_exact,
        include_prices=False,
    )

    exact_match_map = {m.candidate_id: m for m in match_result.exact_matches}
    candidate_models = match_result.candidate_models
    fetch_selected_current_prices(db, candidate_models)

    pairs = [
        (candidate_models[cid], exact_match_map[cid])
        for cid in exact_match_map
        if cid in candidate_models
    ]
    price_result = compare_prices(reference, pairs)

    combined_warnings = list(dict.fromkeys(match_result.warnings + price_result.warnings))
    excluded = [
        ExcludedCandidateResponse.model_validate(item)
        for item in price_result.excluded_non_exact
    ]
    for non_exact in (
        match_result.different_formulation_or_strength + match_result.therapeutic_alternatives
    ):
        excluded.append(
            ExcludedCandidateResponse(
                candidate_id=non_exact.candidate_id,
                brand_name=non_exact.brand_name,
                classification=non_exact.classification.value,
                reason=(
                    f"Excluded from price comparison ({non_exact.classification.value}): "
                    "only EXACT_COMPOSITION_MATCH medicines are price-compared."
                ),
            )
        )

    return MedicineAlternativesResponse(
        reference_medicine_id=price_result.reference_medicine_id,
        reference_brand_name=price_result.reference_brand_name,
        reference_category=price_result.reference_category,
        reference_dosage_form=price_result.reference_dosage_form,
        reference_strength=price_result.reference_strength,
        reference_route=price_result.reference_route,
        reference_price=price_result.reference_price,
        jan_aushadhi_available=price_result.jan_aushadhi_available,
        jan_aushadhi_count=price_result.jan_aushadhi_count,
        comparable_count=price_result.comparable_count,
        unavailable_count=price_result.unavailable_count,
        has_complete_composition=match_result.has_complete_composition,
        limit_per_group=limit_per_group,
        offset=offset,
        has_more_exact=match_result.has_more_exact,
        has_more_different_formulation=match_result.has_more_different_formulation,
        has_more_therapeutic_alternatives=match_result.has_more_therapeutic_alternatives,
        warnings=combined_warnings,
        exact_matches=match_result.exact_matches,
        different_formulation_or_strength=match_result.different_formulation_or_strength,
        therapeutic_alternatives=match_result.therapeutic_alternatives,
        comparisons=price_result.comparisons,
        excluded_non_exact=excluded,
    )

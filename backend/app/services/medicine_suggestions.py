from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Literal

from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session, joinedload

from app.models.medicine import Ingredient, Medicine, MedicineIngredient
from app.schemas.medicine import (
    MedicineIngredientResponse,
    MedicineSuggestionItem,
    MedicineSuggestionsResponse,
    SpellingSuggestionItem,
)
from app.utils.normalization import normalize_ingredient_name, normalize_text

MAX_SUGGESTIONS_LIMIT = 8
MAX_SPELLING_SUGGESTIONS = 5

STRENGTH_WITH_UNIT_RE = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(mg|mcg|ug|gm|gms|g|ml|iu|%|l)\b",
    re.IGNORECASE,
)
NUMBER_TOKEN_RE = re.compile(r"\b\d+(?:\.\d+)?\b")
FORM_QUALIFIER_CANONICAL: dict[str, str] = {
    "sr": "sr",
    "sustained": "sr",
    "er": "er",
    "extended": "er",
    "xr": "xr",
    "cr": "cr",
    "controlled": "cr",
    "mr": "mr",
    "pr": "pr",
    "dt": "dt",
    "dispersible": "dt",
    "md": "md",
    "ec": "ec",
    "gr": "gr",
    "tablet": "tablet",
    "tablets": "tablet",
    "tab": "tablet",
    "tabs": "tablet",
    "capsule": "capsule",
    "capsules": "capsule",
    "cap": "capsule",
    "caps": "capsule",
    "syrup": "syrup",
    "syp": "syrup",
    "suspension": "suspension",
    "susp": "suspension",
    "injection": "injection",
    "inj": "injection",
    "drops": "drops",
    "drop": "drops",
    "cream": "cream",
    "ointment": "ointment",
    "oint": "ointment",
    "gel": "gel",
    "inhaler": "inhaler",
    "rotacap": "rotacap",
    "respules": "respules",
    "powder": "powder",
    "lotion": "lotion",
    "spray": "spray",
}
UNIT_TOKENS = {"mg", "mcg", "ug", "gm", "gms", "g", "ml", "iu", "l"}


@dataclass(frozen=True)
class QueryConstraints:
    raw_query: str
    normalized_query: str
    numbers: tuple[str, ...]
    strength_units: tuple[tuple[str, str], ...]
    form_qualifiers: tuple[str, ...]
    alpha_words: tuple[str, ...]
    alpha_phrase: str
    preserved_suffix_tokens: tuple[str, ...]


@dataclass
class _CandidateRow:
    id: int
    brand_name: str
    normalized_brand_name: str
    strength: str | None
    dosage_form: str | None
    category: str
    is_discontinued: bool
    match_type: Literal["exact", "prefix", "substring", "fuzzy"]
    tier_rank: int
    sub_rank: tuple[int, ...]


def _extract_query_constraints(raw_q: str) -> QueryConstraints:
    norm = normalize_text(raw_q)
    numbers: list[str] = []
    strength_units: list[tuple[str, str]] = []
    for match in STRENGTH_WITH_UNIT_RE.finditer(norm):
        num = match.group(1)
        unit = match.group(2).lower()
        if unit in {"gm", "gms"}:
            unit = "g"
        strength_units.append((num, unit))

    for match in NUMBER_TOKEN_RE.finditer(norm):
        val = match.group(0)
        if val not in numbers:
            numbers.append(val)

    tokens = re.findall(r"[a-z0-9.%]+", norm)
    form_qualifiers: list[str] = []
    alpha_words: list[str] = []
    preserved_suffix_tokens: list[str] = []

    for tok in tokens:
        if any(ch.isdigit() for ch in tok):
            preserved_suffix_tokens.append(tok)
            continue
        if tok in UNIT_TOKENS:
            preserved_suffix_tokens.append(tok)
            continue
        canonical_form = FORM_QUALIFIER_CANONICAL.get(tok)
        if canonical_form:
            if canonical_form not in form_qualifiers:
                form_qualifiers.append(canonical_form)
            preserved_suffix_tokens.append(tok)
            continue
        alpha_words.append(tok)

    return QueryConstraints(
        raw_query=raw_q,
        normalized_query=norm,
        numbers=tuple(numbers),
        strength_units=tuple(strength_units),
        form_qualifiers=tuple(form_qualifiers),
        alpha_words=tuple(alpha_words),
        alpha_phrase=" ".join(alpha_words).strip(),
        preserved_suffix_tokens=tuple(preserved_suffix_tokens),
    )


def _matches_constraints(
    normalized_brand_name: str,
    strength: str | None,
    dosage_form: str | None,
    constraints: QueryConstraints,
) -> bool:
    """Enforce strict preservation of typed numbers, strength units, and dosage/release qualifiers."""
    strength_norm = normalize_text(strength)
    form_norm = normalize_text(dosage_form)
    combined = f"{normalized_brand_name} {strength_norm} {form_norm}"

    for num in constraints.numbers:
        if not re.search(rf"(?<!\d){re.escape(num)}(?!\d)", combined):
            return False

    for num, unit in constraints.strength_units:
        unit_pattern = "gms?|g" if unit == "g" else re.escape(unit)
        if not re.search(rf"(?<!\d){re.escape(num)}\s*(?:{unit_pattern})(?![a-z])", combined):
            return False

    for qual in constraints.form_qualifiers:
        if qual == "sr":
            if not re.search(r"\b(?:sr|sustained)\b", combined):
                return False
        elif qual == "er":
            if not re.search(r"\b(?:er|extended|xr)\b", combined):
                return False
        elif qual == "cr":
            if not re.search(r"\b(?:cr|controlled)\b", combined):
                return False
        elif not re.search(rf"\b{re.escape(qual)}\b", combined):
            return False

    return True


def _levenshtein_distance(a: str, b: str) -> int:
    """Compute bounded Levenshtein edit distance on short normalized tokens (<= 40 candidates)."""
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        curr = [i]
        for j, cb in enumerate(b, start=1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def _format_composition_from_links(links: list[MedicineIngredient]) -> str | None:
    if not links:
        return None
    sorted_links = sorted(links, key=lambda l: (l.display_order or 0, l.id or 0))
    parts: list[str] = []
    for link in sorted_links:
        ing = link.ingredient
        if not ing:
            continue
        ing_resp = MedicineIngredientResponse(
            ingredient_id=link.ingredient_id,
            ingredient_name=ing.ingredient_name,
            normalized_name=ing.normalized_name,
            ingredient_strength=link.ingredient_strength,
            strength_unit=link.strength_unit,
            raw_strength_text=link.raw_strength_text,
            display_order=link.display_order,
        )
        strength = ing_resp.raw_strength_text
        if not strength and ing_resp.ingredient_strength is not None:
            strength = f"{ing_resp.ingredient_strength}{ing_resp.strength_unit or ''}"
        parts.append(f"{ing_resp.ingredient_name} ({strength})" if strength else ing_resp.ingredient_name)
    return " + ".join(parts) if parts else None


def _run_word_trigram_brand_query(
    db: Session,
    term: str,
    numbers: tuple[str, ...],
    first_alpha: str = "",
    limit: int = 40,
) -> list[tuple[int, str, str, str | None, str | None, str, bool, float]]:
    """Use idx_medicines_brand_trgm (pg_trgm word_similarity) cleanly inside AUTOCOMMIT or active tx."""
    strength_clauses = [
        or_(
            Medicine.normalized_brand_name.ilike(f"%{num}%"),
            Medicine.strength.ilike(f"%{num}%"),
        )
        for num in numbers
    ]
    wsim_expr = func.word_similarity(term, Medicine.normalized_brand_name)

    def _build_stmt(prefix_filter: str | None, row_limit: int):
        filters = [Medicine.normalized_brand_name.op("%>")(term), *strength_clauses]
        if prefix_filter:
            filters.append(Medicine.normalized_brand_name.ilike(f"{prefix_filter}%"))
        return (
            select(
                Medicine.id,
                Medicine.brand_name,
                Medicine.normalized_brand_name,
                Medicine.strength,
                Medicine.dosage_form,
                Medicine.category,
                Medicine.is_discontinued,
                wsim_expr.label("wsim"),
            )
            .where(*filters)
            .order_by(
                wsim_expr.desc(),
                Medicine.is_discontinued.asc(),
                func.length(Medicine.brand_name).asc(),
                Medicine.id.asc(),
            )
            .limit(row_limit)
        )

    prefix2 = first_alpha[:2] if len(first_alpha) >= 2 else ""

    def _exec_queries() -> list[tuple[int, str, str, str | None, str | None, str, bool, float]]:
        merged: dict[int, tuple[int, str, str, str | None, str | None, str, bool, float]] = {}
        # Anchored 2-char prefix trigram search catches short typos like "crosin" -> "Crocin" (wsim ~0.428)
        # while allowing edit-distance ranking across up to 80 Cr*/Do*/etc. matches in ~6ms.
        if prefix2:
            for r in db.execute(_build_stmt(prefix2, max(limit * 2, 80))).all():
                merged[int(r.id)] = tuple(r)
        if len(merged) < max(limit * 2, 80):
            for r in db.execute(_build_stmt(None, limit)).all():
                merged.setdefault(int(r.id), tuple(r))
        return list(merged.values())

    iso_level = db.connection().get_execution_options().get("isolation_level")
    if db.in_transaction() and iso_level != "AUTOCOMMIT":
        db.execute(text("SELECT set_config('pg_trgm.word_similarity_threshold', '0.40', true)"))
        return _exec_queries()

    db.execute(text("SET pg_trgm.word_similarity_threshold = 0.40"))
    try:
        return _exec_queries()
    finally:
        try:
            db.execute(text("RESET pg_trgm.word_similarity_threshold"))
        except Exception:
            pass


def _find_fuzzy_ingredients(db: Session, alpha_term: str, limit: int = 5) -> list[tuple[int, str, str, float]]:
    """Query the small normalized ingredients table (~1,800 rows) using pg_trgm similarity."""
    if len(alpha_term) < 3:
        return []
    sim_expr = func.similarity(Ingredient.normalized_name, alpha_term)
    rows = db.execute(
        select(
            Ingredient.id,
            Ingredient.ingredient_name,
            Ingredient.normalized_name,
            sim_expr.label("sim"),
        )
        .where(sim_expr >= 0.38)
        .order_by(sim_expr.desc(), Ingredient.id.asc())
        .limit(limit * 3)
    ).all()

    scored: list[tuple[tuple[int, int, float, int], tuple[int, str, str, float]]] = []
    for r in rows:
        norm = str(r.normalized_name)
        first_char_mismatch = 0 if norm.startswith(alpha_term[:1]) else 1
        ed = _levenshtein_distance(alpha_term, norm.split()[0])
        scored.append(((first_char_mismatch, ed, -float(r.sim), len(norm)), (int(r.id), str(r.ingredient_name), norm, float(r.sim))))
    scored.sort(key=lambda item: item[0])
    return [item[1] for item in scored[:limit]]


def _extract_brand_stem(brand_name: str, alpha_word_count: int) -> str:
    """Extract the readable brand stem before trailing dosage form/strength when building spelling hints."""
    words = brand_name.split()
    stem_words: list[str] = []
    for word in words:
        lowered = word.lower().strip(".,()")
        if any(ch.isdigit() for ch in lowered):
            break
        if lowered in FORM_QUALIFIER_CANONICAL:
            break
        stem_words.append(word)
        if len(stem_words) >= max(alpha_word_count, 1):
            break
    return " ".join(stem_words).strip() or brand_name


def _compose_did_you_mean_text(stem: str, constraints: QueryConstraints) -> tuple[str, str]:
    """Combine corrected spelling stem with user's exact strength/form suffix verbatim."""
    if not constraints.preserved_suffix_tokens:
        return stem.lower(), stem
    suffix = " ".join(constraints.preserved_suffix_tokens)
    return f"{stem.lower()} {suffix}".strip(), f"{stem} {suffix}".strip()


def _fetch_bounded_medicines_for_ingredients(
    db: Session,
    ing_pairs: list[tuple[int, str]],
    constraints: QueryConstraints,
    limit: int = 16,
) -> list[tuple[int, str, str, str | None, str | None, str, bool]]:
    """Fetch medicines containing target ingredient IDs without sorting all ~25k linked rows."""
    if not ing_pairs:
        return []
    strength_filters = [
        or_(
            Medicine.normalized_brand_name.ilike(f"%{num}%"),
            Medicine.strength.ilike(f"%{num}%"),
        )
        for num in constraints.numbers
    ]
    collected: dict[int, tuple[int, str, str, str | None, str | None, str, bool]] = {}

    # 1. Fast prefix/trigram-indexed pass for medicines whose brand starts with the ingredient name
    #    (e.g. "Paracetamol 500mg Tablet" -> ~1 ms via idx_medicines_brand_trgm).
    for _ing_id, ing_norm in ing_pairs[:2]:
        first_token = ing_norm.split()[0] if ing_norm else ""
        if len(first_token) >= 3:
            generic_cap = (
                select(
                    Medicine.id,
                    Medicine.brand_name,
                    Medicine.normalized_brand_name,
                    Medicine.strength,
                    Medicine.dosage_form,
                    Medicine.category,
                    Medicine.is_discontinued,
                )
                .where(Medicine.normalized_brand_name.ilike(f"{first_token}%"), *strength_filters)
                .limit(60)
                .subquery()
            )
            rows = db.execute(
                select(
                    generic_cap.c.id,
                    generic_cap.c.brand_name,
                    generic_cap.c.normalized_brand_name,
                    generic_cap.c.strength,
                    generic_cap.c.dosage_form,
                    generic_cap.c.category,
                    generic_cap.c.is_discontinued,
                )
                .order_by(
                    generic_cap.c.is_discontinued.asc(),
                    func.length(generic_cap.c.brand_name).asc(),
                    generic_cap.c.id.asc(),
                )
                .limit(limit)
            ).all()
            for r in rows:
                if _matches_constraints(str(r.normalized_brand_name), r.strength, r.dosage_form, constraints):
                    collected.setdefault(int(r.id), tuple(r))

    # 2. Bounded junction fallback via idx_medicine_ingredients_ingredient_id (no full 25k sort).
    if len(collected) < limit:
        top_ing_id = ing_pairs[0][0]
        med_id_cap = (
            select(MedicineIngredient.medicine_id)
            .where(MedicineIngredient.ingredient_id == top_ing_id)
            .limit(80)
            .subquery()
        )
        rows = db.execute(
            select(
                Medicine.id,
                Medicine.brand_name,
                Medicine.normalized_brand_name,
                Medicine.strength,
                Medicine.dosage_form,
                Medicine.category,
                Medicine.is_discontinued,
            )
            .join(med_id_cap, med_id_cap.c.medicine_id == Medicine.id)
            .where(*strength_filters)
        ).all()
        valid_rows = [
            tuple(r)
            for r in rows
            if _matches_constraints(str(r.normalized_brand_name), r.strength, r.dosage_form, constraints)
        ]
        valid_rows.sort(key=lambda r: (1 if r[6] else 0, len(str(r[1])), int(r[0])))
        for r in valid_rows:
            collected.setdefault(int(r[0]), r)
            if len(collected) >= limit:
                break

    return list(collected.values())[:limit]


def _build_did_you_mean_items(
    *,
    fuzzy_ings: list[tuple[int, str, str, float]],
    brand_rows: list[tuple[int, str, str, str | None, str | None, str, bool, float]],
    constraints: QueryConstraints,
    search_alpha: str,
    limit: int = MAX_SPELLING_SUGGESTIONS,
) -> list[SpellingSuggestionItem]:
    """Build clickable Did you mean items from already-fetched fuzzy candidates."""
    items: list[SpellingSuggestionItem] = []
    seen_texts: set[str] = {constraints.normalized_query}
    strong_ing_norms: set[str] = set()

    for _ing_id, ing_name, ing_norm, sim in fuzzy_ings:
        if sim < 0.99:
            strong_ing_norms.add(ing_norm)
            query_text, display_label = _compose_did_you_mean_text(ing_name, constraints)
            if query_text not in seen_texts:
                seen_texts.add(query_text)
                items.append(SpellingSuggestionItem(text=query_text, label=display_label, kind="ingredient"))
                if len(items) >= limit:
                    return items

    first_alpha = constraints.alpha_words[0] if constraints.alpha_words else search_alpha
    max_allowed_ed = max(2, len(first_alpha) // 3)
    ranked_brands: list[tuple[tuple[int, int, int, float, int], tuple[str, str]]] = []
    for _id, brand_name, norm_brand, strength, dosage_form, _cat, is_disc, wsim in brand_rows:
        if not _matches_constraints(norm_brand, strength, dosage_form, constraints):
            continue
        first_word = norm_brand.split()[0] if norm_brand else ""
        if not first_word:
            continue
        ed = _levenshtein_distance(first_alpha, first_word)
        same_first_1 = 0 if first_word.startswith(first_alpha[:1]) else 1
        same_first_2 = 0 if first_word.startswith(first_alpha[:2]) else 1
        # Reject unrelated prefix words (e.g. "Jackson Paracetamol ..." when user typed "paracetmol").
        if same_first_1 == 1 and ed > max_allowed_ed:
            continue
        if ed > max_allowed_ed + 1:
            continue
        stem = _extract_brand_stem(brand_name, len(constraints.alpha_words))
        stem_norm = normalize_text(stem)
        if stem_norm in strong_ing_norms:
            continue
        ranked_brands.append(
            (
                (same_first_1, same_first_2, ed, -float(wsim), 1 if is_disc else 0),
                (stem, stem_norm),
            )
        )
    ranked_brands.sort(key=lambda pair: pair[0])

    for _score, (stem, _stem_norm) in ranked_brands:
        query_text, display_label = _compose_did_you_mean_text(stem, constraints)
        if query_text in seen_texts:
            continue
        seen_texts.add(query_text)
        items.append(SpellingSuggestionItem(text=query_text, label=display_label, kind="brand"))
        if len(items) >= limit:
            break

    return items


def get_spelling_suggestions(
    db: Session,
    raw_q: str,
    limit: int = MAX_SPELLING_SUGGESTIONS,
) -> list[SpellingSuggestionItem]:
    """Return spelling suggestions for misspelled brands or active ingredients while preserving typed strength/units."""
    clean_q = " ".join((raw_q or "").split())
    constraints = _extract_query_constraints(clean_q)
    search_alpha = constraints.alpha_phrase or constraints.normalized_query
    if len(search_alpha) < 3:
        return []

    first_alpha = constraints.alpha_words[0] if constraints.alpha_words else search_alpha
    fuzzy_ings = _find_fuzzy_ingredients(db, search_alpha, limit=4)
    brand_rows = _run_word_trigram_brand_query(
        db,
        search_alpha,
        constraints.numbers,
        first_alpha=first_alpha,
        limit=40,
    )
    return _build_did_you_mean_items(
        fuzzy_ings=fuzzy_ings,
        brand_rows=brand_rows,
        constraints=constraints,
        search_alpha=search_alpha,
        limit=limit,
    )


def get_medicine_suggestions(
    db: Session,
    q: str,
    limit: int = MAX_SUGGESTIONS_LIMIT,
) -> MedicineSuggestionsResponse:
    """Return up to 8 ranked medicine suggestions and typo-tolerant spelling suggestions."""
    clean_q = " ".join((q or "").split())
    effective_limit = min(max(limit, 1), MAX_SUGGESTIONS_LIMIT)
    constraints = _extract_query_constraints(clean_q)
    q_norm = constraints.normalized_query

    if len(q_norm) < 2:
        return MedicineSuggestionsResponse(query=clean_q, limit=effective_limit, suggestions=[], did_you_mean=[])

    candidates_by_id: dict[int, _CandidateRow] = {}

    def _add_candidate(
        *,
        med_id: int,
        brand_name: str,
        norm_brand: str,
        strength: str | None,
        dosage_form: str | None,
        category: str,
        is_discontinued: bool,
        match_type: Literal["exact", "prefix", "substring", "fuzzy"],
        tier_rank: int,
        sub_rank: tuple[int, ...],
    ) -> None:
        existing = candidates_by_id.get(med_id)
        if existing is None or (tier_rank, sub_rank) < (existing.tier_rank, existing.sub_rank):
            candidates_by_id[med_id] = _CandidateRow(
                id=med_id,
                brand_name=brand_name,
                normalized_brand_name=norm_brand,
                strength=strength,
                dosage_form=dosage_form,
                category=category,
                is_discontinued=bool(is_discontinued),
                match_type=match_type,
                tier_rank=tier_rank,
                sub_rank=sub_rank,
            )

    # ------------------------------------------------------------------
    # Tier 0: Exact brand name or Jan Aushadhi PMBI code match
    # ------------------------------------------------------------------
    exact_rows = db.execute(
        select(
            Medicine.id,
            Medicine.brand_name,
            Medicine.normalized_brand_name,
            Medicine.strength,
            Medicine.dosage_form,
            Medicine.category,
            Medicine.is_discontinued,
        )
        .where(
            or_(
                Medicine.normalized_brand_name == q_norm,
                Medicine.jan_aushadhi_code == clean_q,
            )
        )
        .order_by(Medicine.is_discontinued.asc(), Medicine.brand_name.asc(), Medicine.id.asc())
        .limit(effective_limit)
    ).all()

    for row in exact_rows:
        _add_candidate(
            med_id=int(row.id),
            brand_name=str(row.brand_name),
            norm_brand=str(row.normalized_brand_name),
            strength=row.strength,
            dosage_form=row.dosage_form,
            category=str(row.category),
            is_discontinued=bool(row.is_discontinued),
            match_type="exact",
            tier_rank=0,
            sub_rank=(1 if row.is_discontinued else 0, len(str(row.brand_name)), int(row.id)),
        )

    # ------------------------------------------------------------------
    # Tier 1: Bounded Brand Prefix Match (uses idx_medicines_brand_trgm)
    # ------------------------------------------------------------------
    if len(candidates_by_id) < effective_limit:
        inner_cap = 150 if len(q_norm) == 2 else 100
        prefix_sub = (
            select(
                Medicine.id,
                Medicine.brand_name,
                Medicine.normalized_brand_name,
                Medicine.strength,
                Medicine.dosage_form,
                Medicine.category,
                Medicine.is_discontinued,
            )
            .where(Medicine.normalized_brand_name.ilike(f"{q_norm}%"))
            .limit(inner_cap)
            .subquery()
        )
        prefix_rows = db.execute(
            select(
                prefix_sub.c.id,
                prefix_sub.c.brand_name,
                prefix_sub.c.normalized_brand_name,
                prefix_sub.c.strength,
                prefix_sub.c.dosage_form,
                prefix_sub.c.category,
                prefix_sub.c.is_discontinued,
            )
            .order_by(
                prefix_sub.c.normalized_brand_name.startswith(f"{q_norm} ").desc(),
                prefix_sub.c.is_discontinued.asc(),
                func.length(prefix_sub.c.brand_name).asc(),
                prefix_sub.c.brand_name.asc(),
                prefix_sub.c.id.asc(),
            )
            .limit(effective_limit)
        ).all()

        for row in prefix_rows:
            norm_brand = str(row.normalized_brand_name)
            word_boundary_miss = 0 if (norm_brand == q_norm or norm_brand.startswith(f"{q_norm} ")) else 1
            _add_candidate(
                med_id=int(row.id),
                brand_name=str(row.brand_name),
                norm_brand=norm_brand,
                strength=row.strength,
                dosage_form=row.dosage_form,
                category=str(row.category),
                is_discontinued=bool(row.is_discontinued),
                match_type="exact" if norm_brand == q_norm else "prefix",
                tier_rank=0 if norm_brand == q_norm else 1,
                sub_rank=(word_boundary_miss, 1 if row.is_discontinued else 0, len(str(row.brand_name)), int(row.id)),
            )

    # ------------------------------------------------------------------
    # Tier 2: Substring / Ingredient / Full-Text Match (len >= 3 or exact ing)
    # ------------------------------------------------------------------
    ing_norm = normalize_ingredient_name(clean_q)
    alpha_ing_norm = normalize_ingredient_name(constraints.alpha_phrase) if constraints.alpha_phrase else ""
    exact_ing_terms = [t for t in dict.fromkeys([ing_norm, alpha_ing_norm]) if t]

    if len(candidates_by_id) < effective_limit and exact_ing_terms:
        ing_pairs = [
            (int(r.id), str(r.normalized_name))
            for r in db.execute(
                select(Ingredient.id, Ingredient.normalized_name).where(Ingredient.normalized_name.in_(exact_ing_terms))
            ).all()
        ]
        if ing_pairs:
            ing_med_rows = _fetch_bounded_medicines_for_ingredients(db, ing_pairs, constraints, limit=16)
            for med_id, brand_name, norm_brand, strength, dosage_form, category, is_disc in ing_med_rows:
                _add_candidate(
                    med_id=med_id,
                    brand_name=brand_name,
                    norm_brand=norm_brand,
                    strength=strength,
                    dosage_form=dosage_form,
                    category=category,
                    is_discontinued=is_disc,
                    match_type="substring",
                    tier_rank=2,
                    sub_rank=(0, 1 if is_disc else 0, len(brand_name), med_id),
                )

    if len(candidates_by_id) < effective_limit and len(q_norm) >= 3:
        sub_cap = (
            select(
                Medicine.id,
                Medicine.brand_name,
                Medicine.normalized_brand_name,
                Medicine.strength,
                Medicine.dosage_form,
                Medicine.category,
                Medicine.is_discontinued,
            )
            .where(Medicine.normalized_brand_name.ilike(f"%{q_norm}%"))
            .limit(80)
            .subquery()
        )
        sub_rows = db.execute(
            select(
                sub_cap.c.id,
                sub_cap.c.brand_name,
                sub_cap.c.normalized_brand_name,
                sub_cap.c.strength,
                sub_cap.c.dosage_form,
                sub_cap.c.category,
                sub_cap.c.is_discontinued,
            )
            .order_by(sub_cap.c.is_discontinued.asc(), func.length(sub_cap.c.brand_name).asc(), sub_cap.c.id.asc())
            .limit(effective_limit)
        ).all()
        for row in sub_rows:
            _add_candidate(
                med_id=int(row.id),
                brand_name=str(row.brand_name),
                norm_brand=str(row.normalized_brand_name),
                strength=row.strength,
                dosage_form=row.dosage_form,
                category=str(row.category),
                is_discontinued=bool(row.is_discontinued),
                match_type="substring",
                tier_rank=2,
                sub_rank=(1, 1 if row.is_discontinued else 0, len(str(row.brand_name)), int(row.id)),
            )

    if len(candidates_by_id) < effective_limit and len(q_norm) >= 3:
        ts_query = func.plainto_tsquery("english", q_norm)
        fts_rows = db.execute(
            select(
                Medicine.id,
                Medicine.brand_name,
                Medicine.normalized_brand_name,
                Medicine.strength,
                Medicine.dosage_form,
                Medicine.category,
                Medicine.is_discontinued,
            )
            .where(Medicine.search_vector.op("@@")(ts_query))
            .order_by(Medicine.is_discontinued.asc(), func.length(Medicine.brand_name).asc(), Medicine.id.asc())
            .limit(24)
        ).all()
        for row in fts_rows:
            norm_brand = str(row.normalized_brand_name)
            if not _matches_constraints(norm_brand, row.strength, row.dosage_form, constraints):
                continue
            _add_candidate(
                med_id=int(row.id),
                brand_name=str(row.brand_name),
                norm_brand=norm_brand,
                strength=row.strength,
                dosage_form=row.dosage_form,
                category=str(row.category),
                is_discontinued=bool(row.is_discontinued),
                match_type="substring",
                tier_rank=2,
                sub_rank=(2, 1 if row.is_discontinued else 0, len(str(row.brand_name)), int(row.id)),
            )

    # ------------------------------------------------------------------
    # Tier 3: Fuzzy Typo Fallback (pg_trgm) + "Did you mean?" hints
    # ------------------------------------------------------------------
    did_you_mean: list[SpellingSuggestionItem] = []
    fuzzy_alpha = constraints.alpha_phrase or q_norm
    if len(candidates_by_id) < effective_limit and len(fuzzy_alpha) >= 3:
        first_alpha = constraints.alpha_words[0] if constraints.alpha_words else fuzzy_alpha
        # 3a. Fuzzy ingredient fallback (bounded via _fetch_bounded_medicines_for_ingredients)
        fuzzy_ings = _find_fuzzy_ingredients(db, fuzzy_alpha, limit=3)
        if fuzzy_ings:
            ing_pairs = [(item[0], item[2]) for item in fuzzy_ings]
            ing_fuzzy_rows = _fetch_bounded_medicines_for_ingredients(db, ing_pairs, constraints, limit=16)
            for med_id, brand_name, norm_brand, strength, dosage_form, category, is_disc in ing_fuzzy_rows:
                starts_with_ing = 0 if norm_brand.startswith(fuzzy_ings[0][2].split()[0]) else 1
                _add_candidate(
                    med_id=med_id,
                    brand_name=brand_name,
                    norm_brand=norm_brand,
                    strength=strength,
                    dosage_form=dosage_form,
                    category=category,
                    is_discontinued=is_disc,
                    match_type="fuzzy",
                    tier_rank=3,
                    sub_rank=(0, starts_with_ing, 1 if is_disc else 0, len(brand_name), med_id),
                )

        # 3b. Fuzzy brand trigram fallback (prefix-anchored + global trigram)
        brand_fuzzy_rows = _run_word_trigram_brand_query(
            db,
            fuzzy_alpha,
            constraints.numbers,
            first_alpha=first_alpha,
            limit=40,
        )
        for med_id, brand_name, norm_brand, strength, dosage_form, category, is_disc, wsim in brand_fuzzy_rows:
            if not _matches_constraints(norm_brand, strength, dosage_form, constraints):
                continue
            first_word = norm_brand.split()[0] if norm_brand else ""
            same_first_1 = 0 if first_word.startswith(first_alpha[:1]) else 1
            same_first_2 = 0 if first_word.startswith(first_alpha[:2]) else 1
            ed = _levenshtein_distance(first_alpha, first_word)
            sim_bucket = max(0, int(round((1.0 - float(wsim)) * 100)))
            _add_candidate(
                med_id=med_id,
                brand_name=brand_name,
                norm_brand=norm_brand,
                strength=strength,
                dosage_form=dosage_form,
                category=category,
                is_discontinued=is_disc,
                match_type="fuzzy",
                tier_rank=3,
                sub_rank=(1 if same_first_1 else 0, same_first_1, same_first_2, ed, sim_bucket, 1 if is_disc else 0, len(brand_name), med_id),
            )

        # Reuse already-fetched fuzzy results to populate Did you mean without extra DB round-trips
        if not any(c.tier_rank in (0, 1) for c in candidates_by_id.values()):
            did_you_mean = _build_did_you_mean_items(
                fuzzy_ings=fuzzy_ings,
                brand_rows=brand_fuzzy_rows,
                constraints=constraints,
                search_alpha=fuzzy_alpha,
                limit=MAX_SPELLING_SUGGESTIONS,
            )

    ordered_candidates = sorted(
        candidates_by_id.values(),
        key=lambda c: (c.tier_rank, c.sub_rank),
    )[:effective_limit]

    if not ordered_candidates:
        return MedicineSuggestionsResponse(
            query=clean_q,
            limit=effective_limit,
            suggestions=[],
            did_you_mean=did_you_mean,
        )

    selected_ids = [c.id for c in ordered_candidates]
    links = db.execute(
        select(MedicineIngredient)
        .options(joinedload(MedicineIngredient.ingredient))
        .where(MedicineIngredient.medicine_id.in_(selected_ids))
    ).scalars().all()

    links_by_med: dict[int, list[MedicineIngredient]] = {}
    for link in links:
        links_by_med.setdefault(int(link.medicine_id), []).append(link)

    suggestions = [
        MedicineSuggestionItem(
            id=c.id,
            name=c.brand_name,
            composition=_format_composition_from_links(links_by_med.get(c.id, [])),
            strength=c.strength,
            dosage_form=c.dosage_form,
            category=c.category,
            is_discontinued=c.is_discontinued,
            match_type=c.match_type,
        )
        for c in ordered_candidates
    ]

    return MedicineSuggestionsResponse(
        query=clean_q,
        limit=effective_limit,
        suggestions=suggestions,
        did_you_mean=did_you_mean,
    )

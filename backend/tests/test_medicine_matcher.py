from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import engine
from app.models.medicine import Ingredient, Manufacturer, Medicine, MedicineIngredient
from app.services.medicine_matcher import (
    MatchClassification,
    MedicineEquivalenceMatcher,
    compare_medicines,
)


def _make_medicine(
    med_id: int,
    brand_name: str,
    *,
    dosage_form: str | None = "Tablet",
    route: str | None = "Oral",
    category: str = "branded",
    manufacturer_name: str | None = "Sample Pharma",
    ingredients: list[tuple[int, str, Decimal | None, str | None, str | None, str | None]] | None = None,
) -> Medicine:
    """Build an in-memory Medicine aggregate for deterministic pairwise unit tests."""
    mfg = Manufacturer(id=med_id, name=manufacturer_name, normalized_name=(manufacturer_name or "").lower()) if manufacturer_name else None
    links: list[MedicineIngredient] = []
    for idx, (ing_id, ing_name, strength_val, strength_unit, raw_text, t_class) in enumerate(ingredients or [], start=1):
        ing = Ingredient(
            id=ing_id,
            ingredient_name=ing_name,
            normalized_name=ing_name.lower(),
            therapeutic_class=t_class,
        )
        links.append(
            MedicineIngredient(
                id=med_id * 100 + idx,
                medicine_id=med_id,
                ingredient_id=ing_id,
                ingredient_strength=strength_val,
                strength_unit=strength_unit,
                raw_strength_text=raw_text,
                display_order=idx,
                ingredient=ing,
            )
        )

    return Medicine(
        id=med_id,
        brand_name=brand_name,
        normalized_brand_name=brand_name.lower(),
        slug=f"med-{med_id}",
        category=category,
        dosage_form=dosage_form,
        route=route,
        pack_size=Decimal("10"),
        pack_unit="tablet",
        pack_label="strip of 10 tablets",
        manufacturer=mfg,
        ingredients=links,
        is_discontinued=False,
    )


def test_exact_match_normalizes_synonyms_and_compatible_units() -> None:
    ref = _make_medicine(
        1,
        "Brand Acetaminophen 500 Tablet",
        ingredients=[(1, "Acetaminophen I.P.", Decimal("500"), "mg", "500mg", None)],
    )
    cand = _make_medicine(
        2,
        "Generic Paracetamol 0.5g Tablet",
        category="generic",
        ingredients=[(2, "Paracetamol", Decimal("0.5"), "g", "0.5g", None)],
    )

    result = compare_medicines(ref, cand)
    assert result.classification == MatchClassification.EXACT_COMPOSITION_MATCH
    assert result.professional_review_required is False
    assert result.has_complete_composition is True
    assert result.mismatches == []
    assert any("500 mg" in reason for reason in result.matching_reasons)
    assert any("Dosage form and release profile match" in reason for reason in result.matching_reasons)


def test_exact_match_concentration_unit_conversion() -> None:
    ref = _make_medicine(
        10,
        "Amox Suspension",
        dosage_form="Suspension",
        route="Oral",
        ingredients=[(10, "Amoxycillin", Decimal("40"), "mg/ml", "200mg/5ml", None)],
    )
    cand = _make_medicine(
        11,
        "Amoxicillin Oral Suspension",
        dosage_form="Suspension",
        route="Oral",
        ingredients=[(11, "Amoxicillin", Decimal("200"), "mg/5ml", "200mg/5ml", None)],
    )
    # Force raw_strength_text parsing path on cand when strength_unit is 'mg/5ml'
    cand.ingredients[0].ingredient_strength = None
    cand.ingredients[0].strength_unit = None

    result = compare_medicines(ref, cand)
    assert result.classification == MatchClassification.EXACT_COMPOSITION_MATCH
    assert result.professional_review_required is False
    assert result.mismatches == []


def test_combination_medicine_exact_and_partial_alternative() -> None:
    combo_ref = _make_medicine(
        20,
        "Augmentin 625 Duo Tablet",
        ingredients=[
            (1, "Amoxycillin", Decimal("500"), "mg", "500mg", None),
            (2, "Potassium Clavulanate", Decimal("125"), "mg", "125mg", None),
        ],
    )
    combo_exact = _make_medicine(
        21,
        "Amoxicillin & Clavulanic Acid Tablet",
        category="jan_aushadhi",
        ingredients=[
            (3, "Clavulanic Acid", Decimal("0.125"), "g", "125mg", None),
            (4, "Amoxicillin", Decimal("0.5"), "g", "500mg", None),
        ],
    )
    mono_partial = _make_medicine(
        22,
        "Amoxicillin 500mg Tablet",
        ingredients=[(4, "Amoxicillin", Decimal("500"), "mg", "500mg", None)],
    )

    exact_res = compare_medicines(combo_ref, combo_exact)
    assert exact_res.classification == MatchClassification.EXACT_COMPOSITION_MATCH
    assert exact_res.professional_review_required is False
    assert any("All 2 combination active ingredients match" in r for r in exact_res.matching_reasons)

    partial_res = compare_medicines(combo_ref, mono_partial)
    assert partial_res.classification == MatchClassification.THERAPEUTIC_ALTERNATIVE
    assert partial_res.professional_review_required is True
    assert any("absent in candidate" in m for m in partial_res.mismatches)


def test_different_strength_and_incompatible_units() -> None:
    ref = _make_medicine(
        30,
        "Dolo 650 Tablet",
        ingredients=[(1, "Paracetamol", Decimal("650"), "mg", "650mg", None)],
    )
    diff_strength = _make_medicine(
        31,
        "Crocin 500 Tablet",
        ingredients=[(1, "Paracetamol", Decimal("500"), "mg", "500mg", None)],
    )
    diff_unit = _make_medicine(
        32,
        "Paracetamol IU Tablet",
        ingredients=[(1, "Paracetamol", Decimal("650"), "iu", "650 IU", None)],
    )

    res_strength = compare_medicines(ref, diff_strength)
    assert res_strength.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert res_strength.professional_review_required is True
    assert any("Strength mismatch" in m for m in res_strength.mismatches)

    res_unit = compare_medicines(ref, diff_unit)
    assert res_unit.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert res_unit.professional_review_required is True
    assert any("Incompatible strength units" in m for m in res_unit.mismatches)


def test_different_dosage_form_release_profile_and_route() -> None:
    ref_tab = _make_medicine(
        40,
        "Diclofenac 50 Tablet",
        dosage_form="Tablet",
        route="Oral",
        ingredients=[(1, "Diclofenac Sodium", Decimal("50"), "mg", "50mg", None)],
    )
    cand_sr = _make_medicine(
        41,
        "Diclofenac 50 Tablet SR",
        dosage_form="Tablet SR",
        route="Oral",
        ingredients=[(1, "Diclofenac", Decimal("50"), "mg", "50mg", None)],
    )
    cand_cap = _make_medicine(
        42,
        "Diclofenac 50 Capsule",
        dosage_form="Capsule",
        route="Oral",
        ingredients=[(1, "Diclofenac", Decimal("50"), "mg", "50mg", None)],
    )
    cand_inj = _make_medicine(
        43,
        "Diclofenac 50 Injection",
        dosage_form="Injection",
        route="Parenteral",
        ingredients=[(1, "Diclofenac", Decimal("50"), "mg", "50mg", None)],
    )

    res_sr = compare_medicines(ref_tab, cand_sr)
    assert res_sr.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert res_sr.professional_review_required is True
    assert any("Release characteristic mismatch" in m for m in res_sr.mismatches)

    res_cap = compare_medicines(ref_tab, cand_cap)
    assert res_cap.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert any("Dosage form mismatch" in m for m in res_cap.mismatches)

    res_inj = compare_medicines(ref_tab, cand_inj)
    assert res_inj.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert any("Administration route mismatch" in m for m in res_inj.mismatches)


def test_missing_or_uncertain_composition_never_exact_match() -> None:
    complete = _make_medicine(
        50,
        "Metformin 500 Tablet",
        ingredients=[(1, "Metformin", Decimal("500"), "mg", "500mg", None)],
    )
    missing_strength = _make_medicine(
        51,
        "Metformin Unknown Strength Tablet",
        ingredients=[(1, "Metformin", None, None, None, None)],
    )
    missing_form = _make_medicine(
        52,
        "Metformin 500 Unknown Form",
        dosage_form=None,
        route=None,
        ingredients=[(1, "Metformin", Decimal("500"), "mg", "500mg", None)],
    )
    no_ingredients = _make_medicine(
        53,
        "Unparsed Medicine",
        ingredients=[],
    )

    res_missing_strength = compare_medicines(complete, missing_strength)
    assert res_missing_strength.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert res_missing_strength.classification != MatchClassification.EXACT_COMPOSITION_MATCH
    assert res_missing_strength.has_complete_composition is False
    assert res_missing_strength.professional_review_required is True
    assert any("insufficient evidence" in m.lower() for m in res_missing_strength.mismatches)

    res_missing_form = compare_medicines(complete, missing_form)
    assert res_missing_form.classification == MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH
    assert res_missing_form.has_complete_composition is False
    assert res_missing_form.professional_review_required is True

    res_no_ing = compare_medicines(complete, no_ingredients)
    assert res_no_ing.classification == MatchClassification.INSUFFICIENT_DATA
    assert res_no_ing.has_complete_composition is False
    assert res_no_ing.professional_review_required is True


def test_therapeutic_alternative_by_class() -> None:
    panto = _make_medicine(
        60,
        "Pan 40 Tablet",
        ingredients=[(1, "Pantoprazole", Decimal("40"), "mg", "40mg", None)],
    )
    omep = _make_medicine(
        61,
        "Omez 20 Capsule",
        dosage_form="Capsule",
        ingredients=[(2, "Omeprazole", Decimal("20"), "mg", "20mg", None)],
    )

    res = compare_medicines(panto, omep)
    assert res.classification == MatchClassification.THERAPEUTIC_ALTERNATIVE
    assert res.professional_review_required is True
    assert any("Proton Pump Inhibitor" in r for r in res.matching_reasons)
    assert any("Professional review required" in m for m in res.mismatches)


def test_pack_size_is_treated_separately_from_equivalence() -> None:
    ref = _make_medicine(
        70,
        "Dolo 650 Strip of 15",
        ingredients=[(1, "Paracetamol", Decimal("650"), "mg", "650mg", None)],
    )
    ref.pack_size = Decimal("15")
    ref.pack_unit = "tablet"
    ref.pack_label = "strip of 15 tablets"

    cand = _make_medicine(
        71,
        "Paracetamol 650 Strip of 10",
        category="jan_aushadhi",
        ingredients=[(2, "Acetaminophen", Decimal("650"), "mg", "650mg", None)],
    )
    cand.pack_size = Decimal("10")
    cand.pack_unit = "tablets"
    cand.pack_label = "10 tablets"

    res = compare_medicines(ref, cand)
    assert res.classification == MatchClassification.EXACT_COMPOSITION_MATCH
    assert res.professional_review_required is False
    assert res.mismatches == []
    assert res.pack_size_differs is True
    assert res.pack_size_note is not None and "Pack size differs" in res.pack_size_note


def test_postgresql_real_medicine_matching_single_and_combination() -> None:
    """Verify real PostgreSQL records match deterministically without price ranking."""
    with Session(engine) as session:
        matcher = MedicineEquivalenceMatcher(session)

        # Single-ingredient: Dolo 650 Tablet -> exact Jan Aushadhi & generic equivalents
        dolo_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
        ).scalar_one()
        dolo_res = matcher.find_equivalents_by_medicine_id(dolo_id, limit_per_group=25)
        assert dolo_res.has_complete_composition is True
        assert len(dolo_res.exact_matches) > 0
        assert any(m.category == "jan_aushadhi" for m in dolo_res.exact_matches)
        assert all(m.classification == MatchClassification.EXACT_COMPOSITION_MATCH for m in dolo_res.exact_matches)
        assert all(m.professional_review_required is False for m in dolo_res.exact_matches)
        # Ensure deterministic non-price sort order (category priority, then brand_name)
        category_priority = {"jan_aushadhi": 0, "generic": 1, "branded": 2}
        sort_keys = [(category_priority[m.category], m.brand_name.lower(), m.candidate_id) for m in dolo_res.exact_matches]
        assert sort_keys == sorted(sort_keys)
        assert len(dolo_res.different_formulation_or_strength) > 0
        assert len(dolo_res.therapeutic_alternatives) > 0

        # Combination medicine: Augmentin 625 Duo Tablet -> exact Jan Aushadhi combination equivalent
        aug_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "augmentin 625 duo tablet").limit(1)
        ).scalar_one()
        aug_res = matcher.find_equivalents_by_medicine_id(aug_id, limit_per_group=25)
        assert aug_res.has_complete_composition is True
        assert len(aug_res.exact_matches) > 0
        assert any(m.category == "jan_aushadhi" for m in aug_res.exact_matches)
        assert all(len(m.ingredient_comparisons) == 2 for m in aug_res.exact_matches)

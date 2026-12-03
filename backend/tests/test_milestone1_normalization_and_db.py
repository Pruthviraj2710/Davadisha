from decimal import Decimal

from app.utils.normalization import (
    compute_composition_hash,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_strength,
    parse_pack_size_label,
    parse_strength_string,
)


def test_ingredient_synonym_normalization() -> None:
    assert normalize_ingredient_name("Amoxycillin (500mg)") == "amoxicillin"
    assert normalize_ingredient_name("Acetaminophen I.P.") == "paracetamol"
    assert normalize_ingredient_name("Potassium Clavulanate") == "clavulanic acid"


def test_dosage_form_preserves_release_profiles() -> None:
    assert normalize_dosage_form("strip of 10 tablets") == "Tablet"
    assert normalize_dosage_form("Tablet SR") == "Tablet SR"
    assert normalize_dosage_form("Prolonged Release Tablets IP") == "Tablet PR"
    assert normalize_dosage_form("Gastro-resistant Tablets IP") == "Tablet EC"
    assert normalize_dosage_form("Tablet") != normalize_dosage_form("Tablet SR")


def test_strength_and_pack_parsing() -> None:
    val, unit = parse_strength_string("500mg")
    assert val == Decimal("500")
    assert unit == "mg"

    c_val, c_unit = parse_strength_string("200mg/5ml")
    assert c_val == Decimal("40")
    assert c_unit == "mg/ml"

    qty, p_unit, form = parse_pack_size_label("strip of 10 tablets")
    assert qty == Decimal("10")
    assert p_unit == "tablet"
    assert form == "Tablet"


def test_composition_hash_strict_equivalence() -> None:
    # Same composition in different units (0.5 g vs 500 mg) must match
    h1 = compute_composition_hash("Tablet", "Oral", [(1, Decimal("500"), "mg"), (2, Decimal("125"), "mg")])
    h2 = compute_composition_hash("Tablet", "Oral", [(2, Decimal("125"), "mg"), (1, Decimal("0.5"), "g")])
    assert h1 is not None
    assert h1 == h2

    # Different strength must NEVER match
    h_diff_strength = compute_composition_hash("Tablet", "Oral", [(1, Decimal("250"), "mg"), (2, Decimal("125"), "mg")])
    assert h_diff_strength != h1

    # Different dosage form (Tablet vs Tablet SR) must NEVER match
    h_sr = compute_composition_hash("Tablet SR", "Oral", [(1, Decimal("500"), "mg"), (2, Decimal("125"), "mg")])
    assert h_sr != h1

    # Missing strength must return None (never match incomplete records)
    assert compute_composition_hash("Tablet", "Oral", [(1, None, "mg")]) is None

    # Integer strength check (ensure 500 does not collapse to 5)
    h_500 = compute_composition_hash("Tablet", "Oral", [(1, Decimal("500"), "mg")])
    h_5 = compute_composition_hash("Tablet", "Oral", [(1, Decimal("5"), "mg")])
    assert h_500 != h_5
    assert normalize_strength(Decimal("500"), "mg")[0] == Decimal("500")

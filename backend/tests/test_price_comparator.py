from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import engine
from app.models.medicine import Ingredient, Manufacturer, Medicine, MedicineIngredient, MedicinePrice
from app.services.medicine_matcher import MatchClassification
from app.services.price_comparator import PriceComparator, compare_prices


def _make_priced_medicine(
    med_id: int,
    brand_name: str,
    *,
    category: str = "branded",
    dosage_form: str | None = "Tablet",
    route: str | None = "Oral",
    pack_size: Decimal | None = Decimal("10"),
    pack_unit: str | None = "tablet",
    pack_label: str | None = "strip of 10 tablets",
    is_discontinued: bool = False,
    ingredients: list[tuple[int, str, Decimal | None, str | None, str | None]] | None = None,
    mrp: Decimal | None = Decimal("100.00"),
    selling_price: Decimal | None = None,
    source: str | None = "Test Catalog",
    source_url: str | None = "https://example.org",
    verified: bool = False,
    include_price_row: bool = True,
) -> Medicine:
    mfg = Manufacturer(id=med_id, name=f"Mfg {med_id}", normalized_name=f"mfg {med_id}")
    links: list[MedicineIngredient] = []
    for idx, (ing_id, ing_name, s_val, s_unit, raw_s) in enumerate(ingredients or [], start=1):
        ing = Ingredient(id=ing_id, ingredient_name=ing_name, normalized_name=ing_name.lower())
        links.append(
            MedicineIngredient(
                id=med_id * 100 + idx,
                medicine_id=med_id,
                ingredient_id=ing_id,
                ingredient_strength=s_val,
                strength_unit=s_unit,
                raw_strength_text=raw_s,
                display_order=idx,
                ingredient=ing,
            )
        )

    prices: list[MedicinePrice] = []
    if include_price_row:
        prices.append(
            MedicinePrice(
                id=med_id * 10,
                medicine_id=med_id,
                mrp=mrp,
                selling_price=selling_price,
                price_per_unit=None,
                currency="INR",
                source=source or "Unknown",
                source_url=source_url,
                source_reference=f"REF-{med_id}",
                verified=verified,
                verification_status="verified" if verified else "unverified",
                is_current=True,
                last_updated=datetime(2026, 12, 3, 12, 0, tzinfo=timezone.utc),
            )
        )

    return Medicine(
        id=med_id,
        brand_name=brand_name,
        normalized_brand_name=brand_name.lower(),
        slug=f"med-{med_id}",
        category=category,
        dosage_form=dosage_form,
        strength=" + ".join(raw for _, _, _, _, raw in (ingredients or []) if raw) or None,
        route=route,
        pack_size=pack_size,
        pack_unit=pack_unit,
        pack_label=pack_label,
        manufacturer=mfg,
        ingredients=links,
        prices=prices,
        is_discontinued=is_discontinued,
    )


def test_price_comparison_across_different_pack_sizes() -> None:
    ref = _make_priced_medicine(
        1,
        "Dolo 650 Tablet",
        category="branded",
        pack_size=Decimal("15"),
        pack_unit="tablet",
        pack_label="strip of 15 tablets",
        ingredients=[(1, "Paracetamol", Decimal("650"), "mg", "650mg")],
        mrp=Decimal("30.00"),  # 2.0000 per tablet
    )
    ja = _make_priced_medicine(
        2,
        "Paracetamol Tablets IP 650 mg",
        category="jan_aushadhi",
        pack_size=Decimal("10"),
        pack_unit="tablets",  # plural normalized to tablet
        pack_label="10 tablets",
        ingredients=[(2, "Acetaminophen", Decimal("650"), "mg", "650mg")],
        mrp=Decimal("10.00"),
        selling_price=Decimal("10.00"),  # 1.0000 per tablet
        source="PMBI Jan Aushadhi Rate Card",
        verified=True,
    )

    result = compare_prices(ref, [ja])
    assert result.jan_aushadhi_available is True
    assert result.jan_aushadhi_count == 1
    assert result.comparable_count == 1
    assert result.unavailable_count == 0
    assert result.reference_price.unit_price == Decimal("2.0000")

    item = result.comparisons[0]
    assert item.comparable is True
    assert item.pack_size_differs is True
    assert item.unit_price == Decimal("1.0000")
    assert item.savings_per_unit == Decimal("1.0000")
    assert item.savings_for_reference_pack == Decimal("15.00")
    assert item.savings_percentage == Decimal("50.00")
    assert item.is_cheaper_than_reference is True
    assert item.source == "PMBI Jan Aushadhi Rate Card"
    assert item.last_updated is not None


def test_price_comparison_excludes_non_exact_matches() -> None:
    ref = _make_priced_medicine(
        10,
        "Augmentin 625 Duo Tablet",
        ingredients=[
            (1, "Amoxicillin", Decimal("500"), "mg", "500mg"),
            (2, "Clavulanic Acid", Decimal("125"), "mg", "125mg"),
        ],
        mrp=Decimal("200.00"),
    )
    diff_strength = _make_priced_medicine(
        11,
        "Augmentin 375 Tablet",
        ingredients=[
            (1, "Amoxicillin", Decimal("250"), "mg", "250mg"),
            (2, "Clavulanic Acid", Decimal("125"), "mg", "125mg"),
        ],
        mrp=Decimal("120.00"),
    )
    diff_form = _make_priced_medicine(
        12,
        "Augmentin 625 Tablet SR",
        dosage_form="Tablet SR",
        ingredients=[
            (1, "Amoxicillin", Decimal("500"), "mg", "500mg"),
            (2, "Clavulanic Acid", Decimal("125"), "mg", "125mg"),
        ],
        mrp=Decimal("140.00"),
    )
    mono_alt = _make_priced_medicine(
        13,
        "Amoxicillin 500mg Tablet",
        ingredients=[(1, "Amoxicillin", Decimal("500"), "mg", "500mg")],
        mrp=Decimal("50.00"),
    )

    result = compare_prices(ref, [diff_strength, diff_form, mono_alt])
    assert result.comparable_count == 0
    assert result.comparisons == []
    assert result.jan_aushadhi_available is False
    assert len(result.excluded_non_exact) == 3
    assert {e.classification for e in result.excluded_non_exact} == {
        MatchClassification.DIFFERENT_FORMULATION_OR_STRENGTH,
        MatchClassification.THERAPEUTIC_ALTERNATIVE,
    }


def test_missing_price_and_missing_pack_size_marked_unavailable() -> None:
    ref = _make_priced_medicine(
        20,
        "Pan 40 Tablet",
        ingredients=[(1, "Pantoprazole", Decimal("40"), "mg", "40mg")],
        mrp=Decimal("150.00"),
    )
    missing_price = _make_priced_medicine(
        21,
        "Generic Pantoprazole 40 (No Price)",
        category="generic",
        ingredients=[(1, "Pantoprazole", Decimal("40"), "mg", "40mg")],
        mrp=None,
        selling_price=None,
        include_price_row=False,
    )
    missing_pack = _make_priced_medicine(
        22,
        "Generic Pantoprazole 40 (No Pack)",
        category="generic",
        pack_size=None,
        pack_unit=None,
        pack_label=None,
        ingredients=[(1, "Pantoprazole", Decimal("40"), "mg", "40mg")],
        mrp=Decimal("40.00"),
    )
    incompatible_pack_unit = _make_priced_medicine(
        23,
        "Generic Pantoprazole 40 (mL Pack Unit)",
        category="generic",
        pack_size=Decimal("10"),
        pack_unit="ml",
        pack_label="10 ml",
        ingredients=[(1, "Pantoprazole", Decimal("40"), "mg", "40mg")],
        mrp=Decimal("40.00"),
    )

    result = compare_prices(ref, [missing_price, missing_pack, incompatible_pack_unit])
    assert result.comparable_count == 0
    assert result.unavailable_count == 3
    assert result.jan_aushadhi_available is False

    by_id = {item.candidate_id: item for item in result.comparisons}
    assert by_id[21].price_available is False
    assert by_id[21].price_status == "unavailable"
    assert by_id[21].price_display == "Unavailable"
    assert by_id[21].unit_price is None
    assert by_id[21].savings_percentage is None

    assert by_id[22].price_available is True
    assert by_id[22].comparable is False
    assert by_id[22].unit_price is None
    assert by_id[22].unavailable_reason is not None and "Pack size" in by_id[22].unavailable_reason

    assert by_id[23].comparable is False
    assert by_id[23].unavailable_reason is not None and "Incompatible pack units" in by_id[23].unavailable_reason


def test_never_rank_by_price_alone_verified_and_active_win() -> None:
    ref = _make_priced_medicine(
        30,
        "Brand Atorva 10",
        ingredients=[(1, "Atorvastatin", Decimal("10"), "mg", "10mg")],
        mrp=Decimal("100.00"),
    )
    cheaper_discontinued = _make_priced_medicine(
        31,
        "Old Discontinued Atorva 10",
        category="generic",
        is_discontinued=True,
        ingredients=[(1, "Atorvastatin", Decimal("10"), "mg", "10mg")],
        mrp=Decimal("5.00"),
        verified=True,
    )
    cheaper_unverified = _make_priced_medicine(
        32,
        "Unverified Cheap Atorva 10",
        category="generic",
        ingredients=[(1, "Atorvastatin", Decimal("10"), "mg", "10mg")],
        mrp=Decimal("8.00"),
        verified=False,
    )
    verified_ja = _make_priced_medicine(
        33,
        "Atorvastatin Tablets IP 10 mg",
        category="jan_aushadhi",
        ingredients=[(1, "Atorvastatin", Decimal("10"), "mg", "10mg")],
        mrp=Decimal("12.00"),
        selling_price=Decimal("12.00"),
        source="PMBI Jan Aushadhi Rate Card",
        verified=True,
    )

    result = compare_prices(ref, [cheaper_discontinued, cheaper_unverified, verified_ja])
    ordered_ids = [item.candidate_id for item in result.comparisons]
    assert ordered_ids == [33, 32, 31]


def test_postgresql_real_price_comparison_dolo_and_augmentin() -> None:
    """Verify real PostgreSQL price comparisons on single and combination medicines."""
    with Session(engine) as session:
        comparator = PriceComparator(session)

        dolo_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
        ).scalar_one()
        dolo_cmp = comparator.compare_for_medicine_id(dolo_id, limit_exact_matches=50)
        assert dolo_cmp.jan_aushadhi_available is True
        assert dolo_cmp.comparable_count > 0
        assert dolo_cmp.reference_price.unit_price is not None

        ja_items = [item for item in dolo_cmp.comparisons if item.category == "jan_aushadhi" and item.comparable]
        assert len(ja_items) > 0
        ja_item = ja_items[0]
        assert ja_item.verified is True
        assert ja_item.source == "PMBI Jan Aushadhi Rate Card"
        assert ja_item.last_updated is not None
        assert ja_item.unit_price is not None
        assert ja_item.savings_per_unit is not None and ja_item.savings_per_unit > Decimal("0")
        assert ja_item.savings_percentage is not None and ja_item.savings_percentage > Decimal("0")

        aug_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "augmentin 625 duo tablet").limit(1)
        ).scalar_one()
        aug_cmp = comparator.compare_for_medicine_id(aug_id, limit_exact_matches=50)
        assert aug_cmp.jan_aushadhi_available is True
        assert aug_cmp.comparable_count > 0
        assert len(aug_cmp.excluded_non_exact) > 0

from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import engine, get_db
from app.main import app
from app.models.medicine import Ingredient, Manufacturer, Medicine, MedicineIngredient
from app.utils.normalization import compute_import_fingerprint


def test_medicines_api_validation_and_not_found() -> None:
    with TestClient(app) as client:
        # Missing query and filter -> 400
        res_empty = client.get("/api/v1/medicines/search")
        assert res_empty.status_code == 400

        # Invalid category -> 422
        res_bad_cat = client.get("/api/v1/medicines/search?q=dolo&category=invalid_cat")
        assert res_bad_cat.status_code == 422

        # Invalid page -> 422
        res_bad_page = client.get("/api/v1/medicines/search?q=dolo&page=0")
        assert res_bad_page.status_code == 422

        # Invalid medicine id -> 422
        res_bad_id = client.get("/api/v1/medicines/not-an-id")
        assert res_bad_id.status_code == 422

        res_zero_id = client.get("/api/v1/medicines/0")
        assert res_zero_id.status_code == 422

        # Non-existent medicine id -> 404
        res_missing = client.get("/api/v1/medicines/999999999")
        assert res_missing.status_code == 404

        res_missing_alt = client.get("/api/v1/medicines/999999999/alternatives")
        assert res_missing_alt.status_code == 404


def test_medicines_categories_and_search_real_postgresql() -> None:
    with TestClient(app) as client:
        cat_res = client.get("/api/v1/medicines/categories")
        assert cat_res.status_code == 200
        categories = cat_res.json()["categories"]
        assert len(categories) == 4
        assert all(c["medicine_count"] > 0 for c in categories)

        # Brand search
        brand_res = client.get("/api/v1/medicines/search?q=Dolo%20650&limit=5")
        assert brand_res.status_code == 200
        brand_payload = brand_res.json()
        assert brand_payload["total"] >= 1
        first = brand_payload["items"][0]
        assert "dolo 650" in first["brand_name"].lower()
        assert first["dosage_form"] == "Tablet"
        assert first["strength"] == "650mg"
        assert first["manufacturer_name"] is not None
        assert len(first["ingredients"]) == 1

        # Ingredient synonym search (acetaminophen -> paracetamol)
        ing_res = client.get("/api/v1/medicines/search?q=acetaminophen&category=jan_aushadhi&limit=5")
        assert ing_res.status_code == 200
        ing_payload = ing_res.json()
        assert ing_payload["total"] >= 1
        assert all(item["category"] == "jan_aushadhi" for item in ing_payload["items"])

        # Empty search result
        none_res = client.get("/api/v1/medicines/search?q=zzzznotamedicine9999")
        assert none_res.status_code == 200
        assert none_res.json()["total"] == 0
        assert none_res.json()["items"] == []


def test_medicine_detail_and_alternatives_real_postgresql() -> None:
    with Session(engine) as session:
        dolo_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
        ).scalar_one()
        aug_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "augmentin 625 duo tablet").limit(1)
        ).scalar_one()

    with TestClient(app) as client:
        # Combination medicine detail
        detail_res = client.get(f"/api/v1/medicines/{aug_id}")
        assert detail_res.status_code == 200
        detail = detail_res.json()
        assert detail["id"] == aug_id
        assert len(detail["ingredients"]) == 2
        assert detail["manufacturer"]["name"] is not None
        assert len(detail["prices"]) >= 1
        assert detail["prices"][0]["source"] is not None
        assert detail["prices"][0]["last_updated"] is not None
        assert len(detail["sources"]) >= 1

        # Alternatives + price comparison on Dolo 650
        alt_res = client.get(f"/api/v1/medicines/{dolo_id}/alternatives?limit_per_group=50")
        assert alt_res.status_code == 200
        alt = alt_res.json()
        assert alt["reference_medicine_id"] == dolo_id
        assert alt["has_complete_composition"] is True
        assert alt["jan_aushadhi_available"] is True
        assert alt["jan_aushadhi_count"] >= 1
        assert len(alt["exact_matches"]) >= 1
        assert len(alt["different_formulation_or_strength"]) >= 1
        assert len(alt["therapeutic_alternatives"]) >= 1
        assert len(alt["comparisons"]) >= 1
        assert len(alt["excluded_non_exact"]) >= 1

        ja_comp = next(c for c in alt["comparisons"] if c["category"] == "jan_aushadhi")
        assert ja_comp["verified"] is True
        assert ja_comp["source"] == "PMBI Jan Aushadhi Rate Card"
        assert ja_comp["last_updated"] is not None
        assert Decimal(str(ja_comp["unit_price"])) > Decimal("0")
        assert Decimal(str(ja_comp["savings_per_unit"])) > Decimal("0")
        assert Decimal(str(ja_comp["savings_percentage"])) > Decimal("0")
        assert len(ja_comp["matching_reasons"]) >= 1

        # Alias /compare route matches /alternatives
        cmp_res = client.get(f"/api/v1/medicines/{dolo_id}/compare?limit_per_group=10")
        assert cmp_res.status_code == 200
        assert cmp_res.json()["reference_medicine_id"] == dolo_id


def test_medicine_alternatives_unavailable_price_in_rolled_back_tx() -> None:
    """Ensure medicines without price records report 'Unavailable' cleanly without fabricating prices."""
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn)
            mfg = Manufacturer(name="__ApiTestPharma__", normalized_name="__apitestpharma__", country="India")
            ing = session.execute(select(Ingredient).where(Ingredient.normalized_name == "paracetamol")).scalar_one()
            session.add(mfg)
            session.flush()

            fp = compute_import_fingerprint(
                "generic",
                None,
                "__apitest_paracetamol_650_no_price__",
                "__apitestpharma__",
                "Tablet",
                "strip of 10 tablets",
                None,
            )
            med = Medicine(
                brand_name="__ApiTest Paracetamol 650 Tablet__",
                normalized_brand_name="__apitest paracetamol 650 tablet__",
                slug="__apitest-paracetamol-650-no-price__",
                category="generic",
                manufacturer_id=mfg.id,
                dosage_form="Tablet",
                strength="650mg",
                route="Oral",
                pack_size=Decimal("10.000"),
                pack_unit="tablet",
                pack_label="strip of 10 tablets",
                import_fingerprint=fp,
                is_discontinued=False,
            )
            session.add(med)
            session.flush()

            session.add(
                MedicineIngredient(
                    medicine_id=med.id,
                    ingredient_id=ing.id,
                    ingredient_strength=Decimal("650.0000"),
                    strength_unit="mg",
                    raw_strength_text="650mg",
                    display_order=1,
                )
            )
            session.flush()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    res = client.get(f"/api/v1/medicines/{med.id}/alternatives?limit_per_group=10")
                    assert res.status_code == 200
                    payload = res.json()
                    assert payload["reference_price"]["price_available"] is False
                    assert payload["reference_price"]["price_status"] == "unavailable"
                    assert payload["reference_price"]["price_display"] == "Unavailable"
                    assert payload["comparable_count"] == 0
                    assert len(payload["warnings"]) >= 1
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()

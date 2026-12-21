from datetime import datetime, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from app.core.database import engine, get_db, get_read_db
from app.main import app
from app.models.medicine import Ingredient, Manufacturer, Medicine, MedicineIngredient, MedicinePrice
from app.utils.normalization import compute_composition_hash, compute_import_fingerprint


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


def test_alternatives_pagination_jan_aushadhi_priority_and_price_selection() -> None:
    """Verify CTE query count, Jan Aushadhi priority, non-overlapping pagination, and selective current price filtering."""
    with Session(engine) as session:
        dolo_id = session.execute(
            select(Medicine.id).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
        ).scalar_one()

    executed_sql: list[str] = []

    def _capture_sql(conn, cursor, statement, parameters, context, executemany):
        if statement.strip() != "SELECT 1":
            executed_sql.append(statement)

    event.listen(engine, "before_cursor_execute", _capture_sql)
    try:
        with TestClient(app) as client:
            executed_sql.clear()
            page1_res = client.get(f"/api/v1/medicines/{dolo_id}/alternatives")
            assert page1_res.status_code == 200
            # Consolidated pipeline: 1 ref query + 1 candidate CTE query + 1 batched selected-price query
            assert len(executed_sql) == 3

            p1 = page1_res.json()
            assert p1["limit_per_group"] == 10
            assert p1["offset"] == 0
            assert p1["has_more_exact"] is True
            assert len(p1["exact_matches"]) == 10
            assert len(p1["comparisons"]) == 10
            assert p1["exact_matches"][0]["category"] == "jan_aushadhi"
            assert p1["comparisons"][0]["category"] == "jan_aushadhi"

            assert len(p1["therapeutic_alternatives"]) >= 1
            assert all(alt["professional_review_required"] is True for alt in p1["therapeutic_alternatives"])
            comp_ids = {c["candidate_id"] for c in p1["comparisons"]}
            excluded_ids = {e["candidate_id"] for e in p1["excluded_non_exact"]}
            alt_ids = {alt["candidate_id"] for alt in p1["therapeutic_alternatives"]}
            assert alt_ids.isdisjoint(comp_ids)
            assert alt_ids.issubset(excluded_ids)

            p1_exact_ids = [m["candidate_id"] for m in p1["exact_matches"]]
            assert len(p1_exact_ids) == len(set(p1_exact_ids))

            # Page 2 load-more must not duplicate page 1 exact matches and must skip non-exact groups
            executed_sql.clear()
            page2_res = client.get(
                f"/api/v1/medicines/{dolo_id}/alternatives?limit_per_group=10&offset=10&include_non_exact=false"
            )
            assert page2_res.status_code == 200
            assert len(executed_sql) == 3

            p2 = page2_res.json()
            assert p2["offset"] == 10
            assert len(p2["exact_matches"]) == 10
            assert len(p2["comparisons"]) == 10
            assert p2["different_formulation_or_strength"] == []
            assert p2["therapeutic_alternatives"] == []
            p2_exact_ids = [m["candidate_id"] for m in p2["exact_matches"]]
            assert len(p2_exact_ids) == len(set(p2_exact_ids))
            assert set(p1_exact_ids).isdisjoint(set(p2_exact_ids))
    finally:
        event.remove(engine, "before_cursor_execute", _capture_sql)

    # Verify selective current-price selection ignores deprecated prices and excludes non-exact medicines
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn)
            mfg = Manufacturer(name="__CtePriceTestPharma__", normalized_name="__ctepricetestpharma__", country="India")
            ing = Ingredient(ingredient_name="__CteTestPara__", normalized_name="__ctetestpara__")
            session.add_all([mfg, ing])
            session.flush()

            exact_hash = compute_composition_hash("Tablet", "Oral", [(ing.id, Decimal("777"), "mg")])

            def _make_med(brand: str, slug: str, category: str, strength_val: Decimal, comp_hash: str | None) -> Medicine:
                fp = compute_import_fingerprint("generic", None, slug, "__ctepricetestpharma__", "Tablet", "strip of 10", None)
                m = Medicine(
                    brand_name=brand,
                    normalized_brand_name=brand.lower(),
                    slug=slug,
                    category=category,
                    manufacturer_id=mfg.id,
                    dosage_form="Tablet",
                    strength=f"{strength_val}mg",
                    route="Oral",
                    pack_size=Decimal("10.000"),
                    pack_unit="tablet",
                    pack_label="strip of 10 tablets",
                    composition_hash=comp_hash,
                    import_fingerprint=fp,
                    is_discontinued=False,
                )
                session.add(m)
                session.flush()
                session.add(
                    MedicineIngredient(
                        medicine_id=m.id,
                        ingredient_id=ing.id,
                        ingredient_strength=strength_val,
                        strength_unit="mg",
                        raw_strength_text=f"{strength_val}mg",
                        display_order=1,
                    )
                )
                return m

            ref_med = _make_med("__CteTest Ref 777 Tablet__", "__ctetest-ref-777__", "branded", Decimal("777"), exact_hash)
            ja_med = _make_med("__CteTest JanAushadhi 777 Tablet__", "__ctetest-ja-777__", "jan_aushadhi", Decimal("777"), exact_hash)
            non_exact_hash = compute_composition_hash("Tablet", "Oral", [(ing.id, Decimal("888"), "mg")])
            diff_med = _make_med("__CteTest Diff 888 Tablet__", "__ctetest-diff-888__", "generic", Decimal("888"), non_exact_hash)
            session.flush()

            now = datetime.now(timezone.utc)
            session.add_all([
                MedicinePrice(
                    medicine_id=ref_med.id,
                    mrp=Decimal("100.00"),
                    selling_price=Decimal("100.00"),
                    source="Test MRP",
                    verified=True,
                    verification_status="verified",
                    is_current=True,
                    last_updated=now,
                ),
                MedicinePrice(
                    medicine_id=ja_med.id,
                    mrp=Decimal("5.00"),
                    selling_price=Decimal("5.00"),
                    source="Deprecated Old Source",
                    verified=True,
                    verification_status="deprecated",
                    is_current=False,
                    last_updated=now,
                ),
                MedicinePrice(
                    medicine_id=ja_med.id,
                    mrp=Decimal("20.00"),
                    selling_price=Decimal("20.00"),
                    source="PMBI Test Current",
                    verified=True,
                    verification_status="verified",
                    is_current=True,
                    last_updated=now,
                ),
                MedicinePrice(
                    medicine_id=diff_med.id,
                    mrp=Decimal("9.00"),
                    selling_price=Decimal("9.00"),
                    source="Should Not Compare",
                    verified=True,
                    verification_status="verified",
                    is_current=True,
                    last_updated=now,
                ),
            ])
            session.flush()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    res = client.get(f"/api/v1/medicines/{ref_med.id}/alternatives?limit_per_group=5")
                    assert res.status_code == 200
                    body = res.json()
                    assert body["comparable_count"] == 1
                    assert len(body["comparisons"]) == 1
                    comp = body["comparisons"][0]
                    assert comp["candidate_id"] == ja_med.id
                    assert comp["source"] == "PMBI Test Current"
                    assert Decimal(str(comp["effective_price"])) == Decimal("20.00")
                    assert all(c["candidate_id"] != diff_med.id for c in body["comparisons"])
                    assert any(m["candidate_id"] == diff_med.id for m in body["different_formulation_or_strength"])
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_medicine_suggestions_real_postgresql_typos_limits_and_strength_preservation() -> None:
    tier_order = {"exact": 0, "prefix": 1, "substring": 2, "fuzzy": 3}

    with TestClient(app) as client:
        # 1. Queries shorter than 2 normalized characters return empty suggestions
        res_short = client.get("/api/v1/medicines/suggestions?q=d")
        assert res_short.status_code == 200
        short_body = res_short.json()
        assert short_body["suggestions"] == []
        assert short_body["did_you_mean"] == []

        # 2. Maximum 8 suggestions enforced even when limit > 8 is requested
        res_cap = client.get("/api/v1/medicines/suggestions?q=dolo&limit=25")
        assert res_cap.status_code == 200
        cap_body = res_cap.json()
        assert cap_body["limit"] == 8
        assert len(cap_body["suggestions"]) == 8
        for item in cap_body["suggestions"]:
            assert isinstance(item["id"], int) and item["id"] > 0
            assert item["name"]
            assert "composition" in item
            assert "strength" in item

        # 3. Exact match ranks first
        res_exact = client.get("/api/v1/medicines/suggestions?q=Dolo%20650%20Tablet")
        assert res_exact.status_code == 200
        exact_items = res_exact.json()["suggestions"]
        assert len(exact_items) >= 1
        assert exact_items[0]["name"] == "Dolo 650 Tablet"
        assert exact_items[0]["match_type"] == "exact"
        assert exact_items[0]["strength"] == "650mg"

        # 4. Ranking order: exact/prefix before substring, never out of tier order
        res_prefix = client.get("/api/v1/medicines/suggestions?q=Dolo%20650")
        assert res_prefix.status_code == 200
        prefix_items = res_prefix.json()["suggestions"]
        assert len(prefix_items) >= 2
        assert prefix_items[0]["match_type"] in {"exact", "prefix"}
        assert "dolo 650" in prefix_items[0]["name"].lower()
        ranks = [tier_order[item["match_type"]] for item in prefix_items]
        assert ranks == sorted(ranks)

        # 5. Misspelled brand preserves strength ("650", "625", "500 sr")
        res_typo_brand = client.get("/api/v1/medicines/suggestions?q=doloo%20650")
        assert res_typo_brand.status_code == 200
        typo_brand_body = res_typo_brand.json()
        assert len(typo_brand_body["suggestions"]) >= 1
        assert typo_brand_body["suggestions"][0]["name"] == "Dolo 650 Tablet"
        assert all("650" in (item.get("strength") or "") for item in typo_brand_body["suggestions"])
        assert any("dolo 650" in d["text"] for d in typo_brand_body["did_you_mean"])

        res_crocin = client.get("/api/v1/medicines/suggestions?q=crosin")
        assert res_crocin.status_code == 200
        crocin_body = res_crocin.json()
        assert any("crocin" in item["name"].lower() for item in crocin_body["suggestions"])
        assert any(d["text"] == "crocin" and d["kind"] == "brand" for d in crocin_body["did_you_mean"])

        res_aug = client.get("/api/v1/medicines/suggestions?q=augmentn%20625")
        assert res_aug.status_code == 200
        aug_body = res_aug.json()
        assert aug_body["suggestions"][0]["name"] == "Augmentin 625 Duo Tablet"
        assert any("augmentin 625" in d["text"] for d in aug_body["did_you_mean"])

        # Release qualifier ("sr") & strength ("500") preserved for misspelled ingredient+form query
        res_sr = client.get("/api/v1/medicines/suggestions?q=metformn%20500%20sr")
        assert res_sr.status_code == 200
        sr_body = res_sr.json()
        assert len(sr_body["suggestions"]) >= 1
        for item in sr_body["suggestions"]:
            combined = f"{item['name']} {item.get('strength') or ''} {item.get('dosage_form') or ''}".lower()
            assert "500" in combined
            assert ("sr" in combined) or ("sustained" in combined)
        assert any("metformin 500 sr" == d["text"] and d["kind"] == "ingredient" for d in sr_body["did_you_mean"])

        # 6. Misspelled ingredient with explicit unit preserves "500mg"
        res_ing_strength = client.get("/api/v1/medicines/suggestions?q=paracetmol%20500mg")
        assert res_ing_strength.status_code == 200
        ing_body = res_ing_strength.json()
        assert len(ing_body["suggestions"]) >= 1
        for item in ing_body["suggestions"]:
            assert "500mg" in (item.get("strength") or "").lower()
            assert "650mg" not in (item.get("strength") or "").lower()
        assert any(d["text"] == "paracetamol 500mg" and d["kind"] == "ingredient" for d in ing_body["did_you_mean"])

        # 7. Existing /medicines/search preserves schema compatibility and returns did_you_mean on 0 hits
        res_search_ok = client.get("/api/v1/medicines/search?q=Dolo%20650&limit=3")
        assert res_search_ok.status_code == 200
        search_ok = res_search_ok.json()
        assert search_ok["total"] >= 1
        assert search_ok["did_you_mean"] == []

        res_search_typo = client.get("/api/v1/medicines/search?q=paracetmol")
        assert res_search_typo.status_code == 200
        search_typo = res_search_typo.json()
        assert search_typo["total"] == 0
        assert search_typo["items"] == []
        assert any(d["text"] == "paracetamol" and d["kind"] == "ingredient" for d in search_typo["did_you_mean"])


def test_medicine_suggestions_ranking_tiers_exact_prefix_substring_fuzzy_isolated() -> None:
    connection = engine.connect()
    tx = connection.begin()
    try:
        with Session(bind=connection) as session:
            mfg = Manufacturer(name="__SuggRankTestPharma__", normalized_name="__suggranktestpharma__", country="India")
            session.add(mfg)
            session.flush()
            specs = [
                ("Xylozex", "xylozex", "__xylozex-exact__"),
                ("Xylozex Plus Tablet", "xylozex plus tablet", "__xylozex-prefix__"),
                ("Alpha Xylozex Forte Tablet", "alpha xylozex forte tablet", "__xylozex-sub__"),
                ("Xylozax Tablet", "xylozax tablet", "__xylozax-fuzzy__"),
            ]
            created = [
                Medicine(
                    brand_name=brand,
                    normalized_brand_name=norm,
                    slug=slug,
                    dosage_form="Tablet",
                    strength="100mg",
                    route="Oral",
                    pack_size=Decimal("10.000"),
                    pack_unit="tablet",
                    pack_label="strip of 10 tablets",
                    manufacturer_id=mfg.id,
                    category="branded",
                    is_discontinued=False,
                    composition_hash=compute_composition_hash("Tablet", "Oral", [(999999, Decimal("100"), "mg")]),
                    import_fingerprint=compute_import_fingerprint(
                        "branded", None, norm, "__suggranktestpharma__", "Tablet", "strip of 10 tablets", None
                    ),
                )
                for brand, norm, slug in specs
            ]
            session.add_all(created)
            session.flush()

            def _override_get_read_db():
                yield session

            app.dependency_overrides[get_read_db] = _override_get_read_db
            try:
                with TestClient(app) as client:
                    res = client.get("/api/v1/medicines/suggestions?q=xylozex&limit=8")
                    assert res.status_code == 200
                    items = res.json()["suggestions"]
                    names = [item["name"] for item in items]
                    types = {item["name"]: item["match_type"] for item in items}
                    assert names[:4] == [
                        "Xylozex",
                        "Xylozex Plus Tablet",
                        "Alpha Xylozex Forte Tablet",
                        "Xylozax Tablet",
                    ]
                    assert [types[n] for n in names[:4]] == ["exact", "prefix", "substring", "fuzzy"]
            finally:
                app.dependency_overrides.clear()
    finally:
        tx.rollback()
        connection.close()

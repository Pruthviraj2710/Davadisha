from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import engine, get_db
from app.core.rate_limit import reset_rate_limits
from app.core.security import hash_password
from app.main import app
from app.models.admin import AuditLog, User
from app.models.medicine import Ingredient, Manufacturer, Medicine, MedicineIngredient, MedicinePrice
from app.utils.normalization import compute_import_fingerprint


def _create_user_headers(
    session: Session,
    client: TestClient,
    *,
    name: str,
    email: str,
    password: str = "UserPass123!",
    role: str = "user",
) -> tuple[User, dict[str, str]]:
    user = User(
        name=name,
        email=email,
        password_hash=hash_password(password),
        role=role,
        is_active=True,
    )
    session.add(user)
    session.flush()
    login_res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert login_res.status_code == 200, login_res.text
    return user, {"Authorization": f"Bearer {login_res.json()['access_token']}"}


def test_savings_dashboard_empty_and_passive_compare_does_not_persist() -> None:
    """Dashboard requires authentication, reports zeroed state cleanly, and passive compare never persists."""
    reset_rate_limits()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            # Clear only within the rolled-back transaction so test is deterministic even if rows exist.
            session.query(AuditLog).filter(AuditLog.entity_type == "medicine_comparison").delete()
            session.flush()

            dolo_id = session.execute(
                select(Medicine.id).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
            ).scalar_one()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    # Unauthenticated access to personal savings endpoints -> 401
                    assert client.get("/api/v1/savings/dashboard").status_code == 401
                    assert (
                        client.post(
                            "/api/v1/savings/comparisons",
                            json={"reference_medicine_id": dolo_id, "alternative_medicine_id": dolo_id},
                        ).status_code
                        == 401
                    )

                    _user, headers = _create_user_headers(
                        session,
                        client,
                        name="Savings Empty User",
                        email="__savings_empty__@example.com",
                    )

                    # Passive comparison browse stays public and must NOT persist comparison history
                    alt_res = client.get(f"/api/v1/medicines/{dolo_id}/alternatives?limit_per_group=10")
                    assert alt_res.status_code == 200

                    dash_res = client.get("/api/v1/savings/dashboard", headers=headers)
                    assert dash_res.status_code == 200
                    dash = dash_res.json()
                    assert dash["has_any_history"] is False
                    assert Decimal(str(dash["total_estimated_savings"])) == Decimal("0.00")
                    assert dash["total_medicines_compared"] == 0
                    assert dash["total_comparisons"] == 0
                    assert Decimal(str(dash["cost_summary"]["original_total_cost"])) == Decimal("0.00")
                    assert Decimal(str(dash["cost_summary"]["alternative_total_cost"])) == Decimal("0.00")
                    assert dash["cost_summary"]["average_savings_percentage"] is None
                    assert dash["monthly_savings"] == []
                    assert dash["recent_comparisons"] == []
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_record_explicit_comparison_real_db_and_filters() -> None:
    """Explicit POST comparison calculates real unit-normalized savings and aggregates monthly/filtered views."""
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            session.query(AuditLog).filter(AuditLog.entity_type == "medicine_comparison").delete()
            session.flush()

            dolo = session.execute(
                select(Medicine).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
            ).scalar_one()
            aug = session.execute(
                select(Medicine).where(Medicine.normalized_brand_name == "augmentin 625 duo tablet").limit(1)
            ).scalar_one()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    owner_user, headers = _create_user_headers(
                        session,
                        client,
                        name="Savings Owner",
                        email="__savings_owner__@example.com",
                    )

                    # Find a real comparable Jan Aushadhi match for Dolo 650
                    alt_res = client.get(f"/api/v1/medicines/{dolo.id}/alternatives?limit_per_group=50")
                    assert alt_res.status_code == 200
                    comparisons = alt_res.json()["comparisons"]
                    ja_item = next(
                        c for c in comparisons if c["category"] == "jan_aushadhi" and c["comparable"] is True
                    )

                    # 1. Record explicit comparison
                    create_res = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers,
                        json={
                            "reference_medicine_id": dolo.id,
                            "alternative_medicine_id": ja_item["candidate_id"],
                        },
                    )
                    assert create_res.status_code == 201
                    rec = create_res.json()
                    saved_log = session.get(AuditLog, rec["id"])
                    assert saved_log is not None and saved_log.user_id == owner_user.id
                    assert rec["original_medicine"]["medicine_id"] == dolo.id
                    assert rec["alternative_medicine"]["medicine_id"] == ja_item["candidate_id"]
                    assert rec["alternative_medicine"]["verified"] is True
                    assert rec["alternative_medicine"]["source"] == "PMBI Jan Aushadhi Rate Card"
                    expected_savings = Decimal(str(ja_item["savings_for_reference_pack"]))
                    assert Decimal(str(rec["estimated_savings"])) == expected_savings
                    assert (
                        Decimal(str(rec["original_pack_cost"])) - Decimal(str(rec["alternative_comparable_cost"]))
                        == Decimal(str(rec["estimated_savings"]))
                    )

                    # 2. Reject non-equivalent medicine comparison (Dolo 650 vs Augmentin 625)
                    non_eq_res = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers,
                        json={"reference_medicine_id": dolo.id, "alternative_medicine_id": aug.id},
                    )
                    assert non_eq_res.status_code == 422

                    # 3. Reject self-comparison & missing ID
                    assert (
                        client.post(
                            "/api/v1/savings/comparisons",
                            headers=headers,
                            json={"reference_medicine_id": dolo.id, "alternative_medicine_id": dolo.id},
                        ).status_code
                        == 400
                    )
                    assert (
                        client.post(
                            "/api/v1/savings/comparisons",
                            headers=headers,
                            json={"reference_medicine_id": dolo.id, "alternative_medicine_id": 999999999},
                        ).status_code
                        == 404
                    )

                    # 4. Also record a second real dated entry (backdated inside AuditLog for multi-month chart test)
                    #    using an exact comparison for Augmentin if comparable exists
                    aug_alt = client.get(f"/api/v1/medicines/{aug.id}/alternatives?limit_per_group=50").json()
                    aug_comp = next((c for c in aug_alt["comparisons"] if c["comparable"] is True), None)
                    assert aug_comp is not None
                    second_res = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers,
                        json={
                            "reference_medicine_id": aug.id,
                            "alternative_medicine_id": aug_comp["candidate_id"],
                        },
                    )
                    assert second_res.status_code == 201
                    second_id = second_res.json()["id"]
                    second_log = session.get(AuditLog, second_id)
                    assert second_log is not None
                    second_log.created_at = datetime(2026, 11, 10, 9, 30, tzinfo=timezone.utc)
                    session.flush()

                    # 5. Full dashboard aggregation
                    dash_res = client.get("/api/v1/savings/dashboard", headers=headers)
                    assert dash_res.status_code == 200
                    dash = dash_res.json()
                    assert dash["has_any_history"] is True
                    assert dash["total_comparisons"] == 2
                    assert dash["total_medicines_compared"] == 2
                    assert len(dash["monthly_savings"]) == 2
                    assert dash["monthly_savings"][0]["month"] == "2026-11"
                    total_orig = Decimal(str(dash["cost_summary"]["original_total_cost"]))
                    total_alt = Decimal(str(dash["cost_summary"]["alternative_total_cost"]))
                    total_saved = Decimal(str(dash["total_estimated_savings"]))
                    assert total_orig - total_alt == total_saved

                    # 6. Medicine filter
                    filtered_med = client.get("/api/v1/savings/dashboard?medicine=Dolo", headers=headers).json()
                    assert filtered_med["total_comparisons"] == 1
                    assert filtered_med["total_medicines_compared"] == 1
                    assert filtered_med["recent_comparisons"][0]["original_medicine"]["medicine_id"] == dolo.id

                    # 7. Date range filter
                    filtered_nov = client.get(
                        "/api/v1/savings/dashboard?date_from=2026-11-01&date_to=2026-11-30",
                        headers=headers,
                    ).json()
                    assert filtered_nov["total_comparisons"] == 1
                    assert filtered_nov["monthly_savings"][0]["month"] == "2026-11"

                    # 8. Invalid date range -> 400
                    bad_range = client.get(
                        "/api/v1/savings/dashboard?date_from=2026-12-10&date_to=2026-12-01",
                        headers=headers,
                    )
                    assert bad_range.status_code == 400
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_reject_comparison_without_valid_price_or_pack_size() -> None:
    """Refuse to record comparisons when prices or pack sizes are missing."""
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            mfg = Manufacturer(name="__SavingsTestMfg__", normalized_name="__savingstestmfg__", country="India")
            ing = session.execute(select(Ingredient).where(Ingredient.normalized_name == "paracetamol")).scalar_one()
            session.add(mfg)
            session.flush()

            dolo = session.execute(
                select(Medicine).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
            ).scalar_one()

            fp_no_price = compute_import_fingerprint(
                "generic",
                None,
                "__savings_test_paracetamol_no_price__",
                "__savingstestmfg__",
                "Tablet",
                "strip of 10 tablets",
                None,
            )
            med_no_price = Medicine(
                brand_name="__SavingsTest Paracetamol 650__",
                normalized_brand_name="__savingstest paracetamol 650__",
                slug="__savingstest-paracetamol-no-price__",
                category="generic",
                manufacturer_id=mfg.id,
                dosage_form="Tablet",
                strength="650mg",
                route="Oral",
                pack_size=Decimal("10.000"),
                pack_unit="tablet",
                pack_label="strip of 10 tablets",
                import_fingerprint=fp_no_price,
                is_discontinued=False,
            )
            session.add(med_no_price)
            session.flush()
            session.add(
                MedicineIngredient(
                    medicine_id=med_no_price.id,
                    ingredient_id=ing.id,
                    ingredient_strength=Decimal("650.0000"),
                    strength_unit="mg",
                    raw_strength_text="650mg",
                    display_order=1,
                )
            )
            session.flush()

            # Also a second medicine with a price but missing pack size
            fp_no_pack = compute_import_fingerprint(
                "generic",
                None,
                "__savings_test_paracetamol_no_pack__",
                "__savingstestmfg__",
                "Tablet",
                None,
                None,
            )
            med_no_pack = Medicine(
                brand_name="__SavingsTest Paracetamol 650 NoPack__",
                normalized_brand_name="__savingstest paracetamol 650 nopack__",
                slug="__savingstest-paracetamol-no-pack__",
                category="generic",
                manufacturer_id=mfg.id,
                dosage_form="Tablet",
                strength="650mg",
                route="Oral",
                pack_size=None,
                pack_unit=None,
                pack_label=None,
                import_fingerprint=fp_no_pack,
                is_discontinued=False,
            )
            session.add(med_no_pack)
            session.flush()
            session.add(
                MedicineIngredient(
                    medicine_id=med_no_pack.id,
                    ingredient_id=ing.id,
                    ingredient_strength=Decimal("650.0000"),
                    strength_unit="mg",
                    raw_strength_text="650mg",
                    display_order=1,
                )
            )
            session.add(
                MedicinePrice(
                    medicine_id=med_no_pack.id,
                    mrp=Decimal("12.00"),
                    selling_price=Decimal("10.00"),
                    currency="INR",
                    source="Test Catalog",
                    verified=True,
                    verification_status="verified",
                    is_current=True,
                )
            )
            session.flush()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    _user, headers = _create_user_headers(
                        session,
                        client,
                        name="Savings Validation User",
                        email="__savings_validation__@example.com",
                    )
                    res1 = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers,
                        json={"reference_medicine_id": dolo.id, "alternative_medicine_id": med_no_price.id},
                    )
                    assert res1.status_code == 422

                    res2 = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers,
                        json={"reference_medicine_id": dolo.id, "alternative_medicine_id": med_no_pack.id},
                    )
                    assert res2.status_code == 422
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_savings_user_data_isolation_and_anonymous_history_excluded() -> None:
    """Users only view their own saved comparisons; legacy user_id=NULL records are never exposed."""
    reset_rate_limits()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            dolo = session.execute(
                select(Medicine).where(Medicine.normalized_brand_name == "dolo 650 tablet").limit(1)
            ).scalar_one()
            aug = session.execute(
                select(Medicine).where(Medicine.normalized_brand_name == "augmentin 625 duo tablet").limit(1)
            ).scalar_one()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    user_a, headers_a = _create_user_headers(
                        session, client, name="Patient Alice", email="__alice_iso__@example.com"
                    )
                    user_b, headers_b = _create_user_headers(
                        session, client, name="Patient Bob", email="__bob_iso__@example.com"
                    )

                    # Save a real Dolo comparison as User A
                    dolo_alts = client.get(f"/api/v1/medicines/{dolo.id}/alternatives?limit_per_group=50").json()
                    dolo_comp = next(c for c in dolo_alts["comparisons"] if c["comparable"] is True)
                    res_a = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers_a,
                        json={"reference_medicine_id": dolo.id, "alternative_medicine_id": dolo_comp["candidate_id"]},
                    )
                    assert res_a.status_code == 201
                    a_log = session.get(AuditLog, res_a.json()["id"])
                    assert a_log is not None and a_log.user_id == user_a.id

                    # Insert a legacy anonymous AuditLog entry (user_id=None) using the same payload shape
                    anon_log = AuditLog(
                        user_id=None,
                        entity_type="medicine_comparison",
                        entity_id=dolo.id,
                        action="explicit_comparison",
                        changes_payload=a_log.changes_payload,
                    )
                    session.add(anon_log)
                    session.flush()

                    # User B sees empty dashboard (no access to Alice's record OR anonymous user_id=None record)
                    dash_b_empty = client.get("/api/v1/savings/dashboard", headers=headers_b).json()
                    assert dash_b_empty["has_any_history"] is False
                    assert dash_b_empty["total_comparisons"] == 0
                    assert dash_b_empty["recent_comparisons"] == []

                    # User B saves an Augmentin comparison -> strictly isolated
                    aug_alts = client.get(f"/api/v1/medicines/{aug.id}/alternatives?limit_per_group=50").json()
                    aug_comp = next(c for c in aug_alts["comparisons"] if c["comparable"] is True)
                    res_b = client.post(
                        "/api/v1/savings/comparisons",
                        headers=headers_b,
                        json={"reference_medicine_id": aug.id, "alternative_medicine_id": aug_comp["candidate_id"]},
                    )
                    assert res_b.status_code == 201
                    b_log = session.get(AuditLog, res_b.json()["id"])
                    assert b_log is not None and b_log.user_id == user_b.id

                    dash_a = client.get("/api/v1/savings/dashboard", headers=headers_a).json()
                    dash_b = client.get("/api/v1/savings/dashboard", headers=headers_b).json()
                    assert dash_a["total_comparisons"] == 1
                    assert dash_a["recent_comparisons"][0]["original_medicine"]["medicine_id"] == dolo.id
                    assert dash_b["total_comparisons"] == 1
                    assert dash_b["recent_comparisons"][0]["original_medicine"]["medicine_id"] == aug.id
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()

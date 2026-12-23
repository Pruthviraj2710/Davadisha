from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import jwt
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import engine, get_db
from app.core.rate_limit import (
    LOGIN_FAILURE_MAX_ATTEMPTS,
    REGISTER_IP_MAX_ATTEMPTS,
    reset_rate_limits,
)
from app.core.security import create_access_token, hash_password, verify_password
from app.main import app
from app.models.admin import AuditLog, DataImportBatch, User
from app.services.admin_dashboard import MAX_ADMIN_CSV_BYTES


def _login_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_admin_auth_and_authorization_boundaries() -> None:
    """Ordinary/editor users and unauthenticated requests must never access admin routes."""
    settings = get_settings()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            ordinary_user = User(
                name="Ordinary User",
                email="__ordinary_user__@example.com",
                password_hash=hash_password("UserPass123!"),
                role="user",
                is_active=True,
            )
            editor_user = User(
                name="Catalog Editor",
                email="__editor_user__@example.com",
                password_hash=hash_password("EditorPass123!"),
                role="editor",
                is_active=True,
            )
            session.add_all([ordinary_user, editor_user])
            session.flush()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    # 1. Unauthenticated requests -> 401
                    assert client.get("/api/v1/auth/me").status_code == 401
                    assert client.get("/api/v1/admin/overview").status_code == 401
                    assert client.get("/api/v1/admin/medicines").status_code == 401
                    assert client.post("/api/v1/admin/medicines", json={"brand_name": "X", "category": "branded"}).status_code == 401
                    assert client.put("/api/v1/admin/medicines/1/price", json={"mrp": 10, "source": "Test"}).status_code == 401
                    assert client.get("/api/v1/admin/imports").status_code == 401

                    # 2. Bad credentials / tampered token -> 401
                    bad_login = client.post(
                        "/api/v1/auth/login",
                        json={"email": settings.ADMIN_EMAIL, "password": "wrong-password"},
                    )
                    assert bad_login.status_code == 401
                    assert (
                        client.get(
                            "/api/v1/admin/overview",
                            headers={"Authorization": "Bearer invalid.jwt.token"},
                        ).status_code
                        == 401
                    )

                    # 3. Ordinary user & non-admin editor -> 403 Forbidden on ALL admin endpoints
                    for acct_email, acct_pw in (
                        ("__ordinary_user__@example.com", "UserPass123!"),
                        ("__editor_user__@example.com", "EditorPass123!"),
                    ):
                        headers = _login_headers(client, acct_email, acct_pw)
                        me_res = client.get("/api/v1/auth/me", headers=headers)
                        assert me_res.status_code == 200
                        assert me_res.json()["role"] in {"user", "editor"}

                        assert client.get("/api/v1/admin/overview", headers=headers).status_code == 403
                        assert client.get("/api/v1/admin/medicines", headers=headers).status_code == 403
                        assert (
                            client.post(
                                "/api/v1/admin/medicines",
                                json={"brand_name": "Blocked", "category": "generic"},
                                headers=headers,
                            ).status_code
                            == 403
                        )
                        assert (
                            client.put(
                                "/api/v1/admin/medicines/1/price",
                                json={"mrp": "12.00", "source": "Blocked"},
                                headers=headers,
                            ).status_code
                            == 403
                        )

                    # 4. Real admin login -> 200 overview with real PostgreSQL counts
                    admin_headers = _login_headers(client, settings.ADMIN_EMAIL, settings.ADMIN_PASSWORD)
                    overview_res = client.get("/api/v1/admin/overview", headers=admin_headers)
                    assert overview_res.status_code == 200
                    overview = overview_res.json()
                    assert overview["total_medicines"] > 250000
                    assert overview["total_manufacturers"] > 100
                    assert overview["missing_composition_count"] > 0
                    assert overview["verified_prices_count"] > 0
                    assert overview["unverified_prices_count"] > 0
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_admin_medicine_crud_quality_review_price_and_audit() -> None:
    """Admin can browse quality queues, create/edit medicines, update prices without auto-verify, and audit changes."""
    settings = get_settings()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    headers = _login_headers(client, settings.ADMIN_EMAIL, settings.ADMIN_PASSWORD)

                    # 1. Review real missing-composition queue & unverified-price queue
                    missing_comp_res = client.get(
                        "/api/v1/admin/medicines?quality_filter=missing_composition&limit=5",
                        headers=headers,
                    )
                    assert missing_comp_res.status_code == 200
                    mc_data = missing_comp_res.json()
                    assert mc_data["total"] > 0
                    assert all(item["has_complete_composition"] is False for item in mc_data["items"])

                    unverified_res = client.get(
                        "/api/v1/admin/medicines?quality_filter=unverified_price&limit=5",
                        headers=headers,
                    )
                    assert unverified_res.status_code == 200
                    assert unverified_res.json()["total"] > 0

                    # 2. Create medicine with incomplete composition & unverified initial price
                    create_payload = {
                        "brand_name": "__AdminTest Calpol Review 500__",
                        "category": "generic",
                        "manufacturer_name": "__AdminTest Pharma Ltd__",
                        "dosage_form": "Tablet",
                        "pack_size": "10",
                        "pack_unit": "tablet",
                        "pack_label": "strip of 10 tablets",
                        "ingredients": [],
                        "initial_price": {
                            "mrp": "18.00",
                            "currency": "INR",
                            "source": "Admin Manual Entry",
                            "verification_status": "unverified",
                            "mark_verified": False,
                        },
                    }
                    create_res = client.post("/api/v1/admin/medicines", json=create_payload, headers=headers)
                    assert create_res.status_code == 201, create_res.text
                    created = create_res.json()
                    med_id = created["id"]
                    assert created["has_complete_composition"] is False
                    assert created["current_price"]["verified"] is False
                    assert created["current_price"]["verification_status"] == "unverified"

                    # Duplicate create must be rejected (409 Conflict)
                    dup_res = client.post("/api/v1/admin/medicines", json=create_payload, headers=headers)
                    assert dup_res.status_code == 409

                    # 3. Edit medicine to add complete ingredient composition
                    update_res = client.patch(
                        f"/api/v1/admin/medicines/{med_id}",
                        json={
                            "brand_name": "__AdminTest Calpol Review 500__",
                            "category": "generic",
                            "manufacturer_name": "__AdminTest Pharma Ltd__",
                            "dosage_form": "Tablet",
                            "route": "Oral",
                            "pack_size": "10",
                            "pack_unit": "tablet",
                            "pack_label": "strip of 10 tablets",
                            "is_discontinued": False,
                            "ingredients": [
                                {
                                    "ingredient_name": "Paracetamol",
                                    "raw_strength_text": "500mg",
                                }
                            ],
                        },
                        headers=headers,
                    )
                    assert update_res.status_code == 200, update_res.text
                    updated = update_res.json()
                    assert updated["has_complete_composition"] is True
                    assert updated["composition_issue"] is None
                    assert updated["strength"] == "500mg"

                    # 4. Reject attempting to set status='verified' without explicit mark_verified=True
                    bad_verify = client.put(
                        f"/api/v1/admin/medicines/{med_id}/price",
                        json={
                            "mrp": "16.00",
                            "source": "PMBI Rate List",
                            "verification_status": "verified",
                            "mark_verified": False,
                        },
                        headers=headers,
                    )
                    assert bad_verify.status_code == 422

                    # 5. Explicitly verify price with source, date, and confirmation
                    price_res = client.put(
                        f"/api/v1/admin/medicines/{med_id}/price",
                        json={
                            "mrp": "16.00",
                            "selling_price": "15.00",
                            "currency": "INR",
                            "source": "PMBI Revised Rate Circular",
                            "source_url": "https://janaushadhi.gov.in",
                            "source_reference": "Admin Ref #2026-12",
                            "verification_status": "verified",
                            "mark_verified": True,
                            "last_updated": "2026-12-01T10:00:00Z",
                        },
                        headers=headers,
                    )
                    assert price_res.status_code == 200, price_res.text
                    priced = price_res.json()
                    assert priced["current_price"]["verified"] is True
                    assert priced["current_price"]["verification_status"] == "verified"
                    assert Decimal(str(priced["current_price"]["price_per_unit"])) == Decimal("1.5000")
                    assert priced["current_price"]["source"] == "PMBI Revised Rate Circular"
                    assert len(priced["prices"]) == 2

                    # 6. Verify audit logs were written
                    logs = list(
                        session.execute(
                            select(AuditLog).where(
                                AuditLog.entity_id == med_id,
                                AuditLog.entity_type.in_(["medicine", "medicine_price"]),
                            )
                        )
                        .scalars()
                        .all()
                    )
                    actions = {log.action for log in logs}
                    assert {"medicine_created", "medicine_updated", "initial_price_recorded", "price_updated"}.issubset(
                        actions
                    )
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_admin_dataset_import_validation_dedup_and_unverified_default() -> None:
    """CSV dataset import validates headers, blocks duplicates, and never marks prices verified automatically."""
    settings = get_settings()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    headers = _login_headers(client, settings.ADMIN_EMAIL, settings.ADMIN_PASSWORD)

                    # 1. Invalid extension or missing required columns -> 422
                    bad_ext = client.post(
                        "/api/v1/admin/imports",
                        data={"dataset_format": "indian_medicine_catalog", "source_name": "Bad Upload"},
                        files={"file": ("not_csv.txt", b"name,mrp\nTest,10\n", "text/plain")},
                        headers=headers,
                    )
                    assert bad_ext.status_code == 422

                    missing_cols = client.post(
                        "/api/v1/admin/imports",
                        data={"dataset_format": "jan_aushadhi_pmbi", "source_name": "Missing JA Code"},
                        files={"file": ("bad.csv", b"name,mrp_inr\nMedA,10\n", "text/csv")},
                        headers=headers,
                    )
                    assert missing_cols.status_code == 422

                    # 2. Valid CSV with 2 unique rows + 1 in-file duplicate + 1 invalid blank row
                    csv_content = (
                        "id,name,price(₹),Is_discontinued,manufacturer_name,pack_size_label,short_composition1,short_composition2\n"
                        "imp-1,__AdminImportMed Alpha 500__,45.00,FALSE,__AdminImportLabs__,strip of 10 tablets,Paracetamol (500mg),\n"
                        "imp-1-dup,__AdminImportMed Alpha 500__,45.00,FALSE,__AdminImportLabs__,strip of 10 tablets,Paracetamol (500mg),\n"
                        "imp-2,__AdminImportMed Beta Duo__,80.00,FALSE,__AdminImportLabs__,strip of 10 tablets,Amoxicillin (500mg),Clavulanic Acid (125mg)\n"
                        "imp-bad,,20.00,FALSE,__AdminImportLabs__,strip of 10 tablets,Paracetamol (500mg),\n"
                    ).encode("utf-8")

                    res1 = client.post(
                        "/api/v1/admin/imports",
                        data={
                            "dataset_format": "indian_medicine_catalog",
                            "source_name": "Admin Verified Source Test CSV",
                            "source_url": "https://example.org/catalog.csv",
                            "licence": "CC0",
                        },
                        files={"file": ("admin_sample.csv", csv_content, "text/csv")},
                        headers=headers,
                    )
                    assert res1.status_code == 201, res1.text
                    payload1 = res1.json()
                    assert payload1["batch"]["records_total"] == 4
                    assert payload1["batch"]["records_inserted"] == 2
                    assert payload1["duplicate_count"] == 1
                    assert payload1["invalid_row_count"] == 1
                    assert payload1["prices_verification_status"] == "pending_review"

                    # Ensure uploaded medicine prices are NEVER automatically marked verified
                    imported_rows = client.get(
                        "/api/v1/admin/medicines?q=__AdminImportMed&limit=10",
                        headers=headers,
                    ).json()
                    assert imported_rows["total"] == 2
                    for row in imported_rows["items"]:
                        assert row["current_price"]["verified"] is False
                        assert row["current_price"]["verification_status"] == "pending_review"

                    # 3. Re-importing same CSV skips all existing rows via duplicate fingerprint protection
                    res2 = client.post(
                        "/api/v1/admin/imports",
                        data={
                            "dataset_format": "indian_medicine_catalog",
                            "source_name": "Admin Verified Source Test CSV",
                        },
                        files={"file": ("admin_sample.csv", csv_content, "text/csv")},
                        headers=headers,
                    )
                    assert res2.status_code == 201
                    payload2 = res2.json()
                    assert payload2["batch"]["records_inserted"] == 0
                    assert payload2["duplicate_count"] == 3
                    assert payload2["invalid_row_count"] == 1

                    # Confirm DataImportBatch & AuditLog recorded
                    assert session.get(DataImportBatch, payload1["batch"]["id"]) is not None
                    history_res = client.get("/api/v1/admin/imports", headers=headers)
                    assert history_res.status_code == 200
                    assert len(history_res.json()["batches"]) >= 2

                    # 4. Invalid / negative price cell rejected as invalid row
                    bad_price_csv = (
                        "name,price(₹),manufacturer_name,pack_size_label,short_composition1\n"
                        "__NegPriceMed__,-15.00,__TestLab__,strip of 10 tablets,Paracetamol (500mg)\n"
                    ).encode("utf-8")
                    bad_price_res = client.post(
                        "/api/v1/admin/imports",
                        data={"dataset_format": "indian_medicine_catalog", "source_name": "Bad Price CSV"},
                        files={"file": ("bad_price.csv", bad_price_csv, "text/csv")},
                        headers=headers,
                    )
                    assert bad_price_res.status_code == 201
                    bp = bad_price_res.json()
                    assert bp["batch"]["records_inserted"] == 0
                    assert bp["invalid_row_count"] == 1

                    # 5. Oversized CSV (> 10 MB) -> 413 Request Entity Too Large
                    oversized = b"name,mrp\n" + (b"x" * MAX_ADMIN_CSV_BYTES)
                    big_res = client.post(
                        "/api/v1/admin/imports",
                        data={"dataset_format": "indian_medicine_catalog", "source_name": "Oversized"},
                        files={"file": ("huge.csv", oversized, "text/csv")},
                        headers=headers,
                    )
                    assert big_res.status_code == 413
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_security_jwt_config_bcrypt_expired_inactive_and_role_downgrade() -> None:
    """Verify JWT secret config rules, bcrypt bounds, and rejection of expired, inactive, and stale tokens."""
    settings = get_settings()

    # 1. Missing, placeholder, or short (<32 bytes) JWT_SECRET_KEY must fail validation
    for bad_secret in (None, "", "change-this-in-production", "short-secret-123"):
        with pytest.raises(ValidationError):
            Settings(
                _env_file=None,
                DATABASE_URL="postgresql+psycopg://localhost:5432/davadisha",
                JWT_SECRET_KEY=bad_secret,
            )

    # 2. Password hashing enforces real bcrypt & 72-byte safety
    pw_hash = hash_password("StrongAdmin#Pass99")
    assert pw_hash.startswith(("$2a$", "$2b$", "$2y$"))
    assert verify_password("StrongAdmin#Pass99", pw_hash) is True
    assert verify_password("wrong", pw_hash) is False
    assert verify_password("StrongAdmin#Pass99", "plaintext-not-bcrypt") is False
    with pytest.raises(ValueError):
        hash_password("")
    with pytest.raises(ValueError):
        hash_password("x" * 80)

    # 3. Expired, inactive-user, and downgraded-role tokens must all be rejected
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            temp_admin = User(
                name="Temp Admin",
                email="__temp_sec_admin__@example.com",
                password_hash=hash_password("TempAdmin#Pass123"),
                role="admin",
                is_active=True,
            )
            session.add(temp_admin)
            session.flush()

            valid_token, _ = create_access_token(temp_admin)
            expired_payload = {
                "sub": str(temp_admin.id),
                "email": temp_admin.email,
                "role": "admin",
                "iat": int((datetime.now(timezone.utc) - timedelta(hours=2)).timestamp()),
                "exp": int((datetime.now(timezone.utc) - timedelta(minutes=5)).timestamp()),
            }
            expired_token = jwt.encode(
                expired_payload,
                settings.JWT_SECRET_KEY,
                algorithm=settings.JWT_ALGORITHM,
            )

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    # Confirm valid token currently works
                    assert (
                        client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {valid_token}"}).status_code
                        == 200
                    )

                    # Expired token -> 401
                    assert (
                        client.get(
                            "/api/v1/admin/overview",
                            headers={"Authorization": f"Bearer {expired_token}"},
                        ).status_code
                        == 401
                    )

                    # Deactivate user after issuing token -> token rejected (401) and login rejected (403)
                    temp_admin.is_active = False
                    session.flush()
                    assert (
                        client.get(
                            "/api/v1/admin/overview",
                            headers={"Authorization": f"Bearer {valid_token}"},
                        ).status_code
                        == 401
                    )
                    assert (
                        client.post(
                            "/api/v1/auth/login",
                            json={"email": temp_admin.email, "password": "TempAdmin#Pass123"},
                        ).status_code
                        == 403
                    )

                    # Re-activate user but downgrade role -> previously issued 'admin' token rejected (401)
                    temp_admin.is_active = True
                    temp_admin.role = "user"
                    session.flush()
                    assert (
                        client.get(
                            "/api/v1/admin/overview",
                            headers={"Authorization": f"Bearer {valid_token}"},
                        ).status_code
                        == 401
                    )
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()


def test_public_user_registration_role_lock_and_duplicate_email() -> None:
    """Public signup always creates role='user', rejects elevated role payloads, and blocks duplicate emails."""
    reset_rate_limits()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    # 1. Valid ordinary registration -> 201 Created, role="user", JWT verified by /auth/me
                    reg_res = client.post(
                        "/api/v1/auth/register",
                        json={
                            "name": "  Asha   Kulkarni ",
                            "email": "Asha.TestUser@Example.COM",
                            "password": "StrongPassword#2026",
                        },
                    )
                    assert reg_res.status_code == 201, reg_res.text
                    reg_data = reg_res.json()
                    assert reg_data["user"]["email"] == "asha.testuser@example.com"
                    assert reg_data["user"]["name"] == "Asha Kulkarni"
                    assert reg_data["user"]["role"] == "user"
                    assert reg_data["user"]["is_active"] is True
                    user_token = reg_data["access_token"]

                    # Verify bcrypt password hash (never plaintext) and DB role="user"
                    db_user = session.execute(
                        select(User).where(User.email == "asha.testuser@example.com")
                    ).scalar_one()
                    assert db_user.role == "user"
                    assert db_user.password_hash.startswith("$2")
                    assert verify_password("StrongPassword#2026", db_user.password_hash)

                    # Verify /auth/me returns authenticated user & admin routes stay forbidden (403)
                    headers = {"Authorization": f"Bearer {user_token}"}
                    me_res = client.get("/api/v1/auth/me", headers=headers)
                    assert me_res.status_code == 200
                    assert me_res.json()["role"] == "user"
                    assert client.get("/api/v1/admin/overview", headers=headers).status_code == 403

                    # 2. Duplicate email (case-insensitive) -> 409 Conflict
                    dup_res = client.post(
                        "/api/v1/auth/register",
                        json={
                            "name": "Another Asha",
                            "email": "asha.testuser@example.com",
                            "password": "AnotherPassword#2026",
                        },
                    )
                    assert dup_res.status_code == 409

                    # 3. Attempting self-registration with role="admin" or "editor" -> 422 rejected
                    for attempted_role in ("admin", "editor"):
                        escalate_res = client.post(
                            "/api/v1/auth/register",
                            json={
                                "name": "Attacker",
                                "email": f"__attacker_{attempted_role}__@example.com",
                                "password": "AttackPassword#2026",
                                "role": attempted_role,
                            },
                        )
                        assert escalate_res.status_code == 422
                        assert (
                            session.execute(
                                select(User).where(User.email == f"__attacker_{attempted_role}__@example.com")
                            ).scalar_one_or_none()
                            is None
                        )

                    # 4. Weak short password -> 422
                    weak_res = client.post(
                        "/api/v1/auth/register",
                        json={
                            "name": "Weak Pass",
                            "email": "__weak__@example.com",
                            "password": "short",
                        },
                    )
                    assert weak_res.status_code == 422
            finally:
                app.dependency_overrides.clear()
        finally:
            reset_rate_limits()
            tx.rollback()


def test_auth_login_and_registration_abuse_rate_limiting() -> None:
    """Excessive failed logins and rapid registration bursts return HTTP 429 with Retry-After."""
    reset_rate_limits()
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")
            user = User(
                name="Rate Limit Target",
                email="__ratelimit_target__@example.com",
                password_hash=hash_password("CorrectPass#123"),
                role="user",
                is_active=True,
            )
            session.add(user)
            session.flush()

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    # 1. Exhaust per-(IP, email) failed login threshold -> 401 then 429
                    for _ in range(LOGIN_FAILURE_MAX_ATTEMPTS):
                        bad = client.post(
                            "/api/v1/auth/login",
                            json={"email": user.email, "password": "WrongPassword!"},
                        )
                        assert bad.status_code == 401

                    throttled_login = client.post(
                        "/api/v1/auth/login",
                        json={"email": user.email, "password": "CorrectPass#123"},
                    )
                    assert throttled_login.status_code == 429
                    assert "retry-after" in {k.lower(): v for k, v in throttled_login.headers.items()}

                    # 2. Exhaust per-IP registration burst threshold -> 429
                    reset_rate_limits()
                    for idx in range(REGISTER_IP_MAX_ATTEMPTS):
                        res = client.post(
                            "/api/v1/auth/register",
                            json={
                                "name": f"Burst User {idx}",
                                "email": f"__burst_{idx}__@example.com",
                                "password": "ValidPassword#123",
                            },
                        )
                        assert res.status_code == 201

                    throttled_reg = client.post(
                        "/api/v1/auth/register",
                        json={
                            "name": "Burst Overflow",
                            "email": "__burst_overflow__@example.com",
                            "password": "ValidPassword#123",
                        },
                    )
                    assert throttled_reg.status_code == 429
                    assert "retry-after" in {k.lower(): v for k, v in throttled_reg.headers.items()}
            finally:
                app.dependency_overrides.clear()
        finally:
            reset_rate_limits()
            tx.rollback()


def test_security_headers_and_cors_wildcard_rejection() -> None:
    """Verify HTTP security headers, no-store on auth routes, and rejection of wildcard CORS with credentials."""
    with pytest.raises(ValidationError):
        Settings(
            DATABASE_URL="postgresql+psycopg://u:p@localhost:5432/db",
            JWT_SECRET_KEY="A_very_strong_random_secret_key_for_unit_testing_only_123456",
            CORS_ORIGINS="*",
        )

    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn, join_transaction_mode="create_savepoint")

            def _override_get_db():
                yield session

            app.dependency_overrides[get_db] = _override_get_db
            try:
                with TestClient(app) as client:
                    res = client.get("/api/v1/auth/me")
                    lower_headers = {k.lower(): v for k, v in res.headers.items()}
                    assert lower_headers.get("x-content-type-options") == "nosniff"
                    assert lower_headers.get("x-frame-options") == "DENY"
                    assert lower_headers.get("referrer-policy") == "strict-origin-when-cross-origin"
                    assert "no-store" in lower_headers.get("cache-control", "")
            finally:
                app.dependency_overrides.clear()
        finally:
            tx.rollback()

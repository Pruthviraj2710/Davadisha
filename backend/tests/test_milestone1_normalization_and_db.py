from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import engine
from app.main import app
from app.models import (
    Ingredient,
    Manufacturer,
    Medicine,
    MedicineIngredient,
    MedicinePrice,
    MedicineSource,
    SearchHistory,
    User,
)
from app.utils.normalization import (
    compute_composition_hash,
    compute_import_fingerprint,
    format_medicine_strength,
    normalize_dosage_form,
    normalize_ingredient_name,
    normalize_strength,
    parse_pack_size_label,
    parse_strength_string,
    slugify_medicine_name,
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


def test_slug_strength_and_fingerprint_helpers() -> None:
    assert slugify_medicine_name("Augmentin 625 Duo Tablet") == "augmentin-625-duo-tablet"
    assert slugify_medicine_name("Dolo 650", "123") == "dolo-650-123"
    assert format_medicine_strength(["500mg", "125mg"]) == "500mg + 125mg"
    assert format_medicine_strength([None, "  "]) is None

    fp1 = compute_import_fingerprint("branded", None, "dolo 650 tablet", "micro labs", "Tablet", "strip of 15 tablets", "abc")
    fp2 = compute_import_fingerprint("branded", None, "dolo 650 tablet", "micro labs", "Tablet", "strip of 15 tablets", "abc")
    fp3 = compute_import_fingerprint("branded", None, "dolo 650 tablet", "other lab", "Tablet", "strip of 15 tablets", "abc")
    assert fp1 == fp2
    assert fp1 != fp3


def test_database_schema_tables_columns_and_indexes() -> None:
    inspector = inspect(engine)
    tables = set(inspector.get_table_names(schema="public"))
    expected_tables = {
        "medicines",
        "ingredients",
        "medicine_ingredients",
        "manufacturers",
        "medicine_prices",
        "medicine_sources",
        "users",
        "search_history",
        "audit_logs",
        "data_import_batches",
    }
    assert expected_tables.issubset(tables)

    def col_names(table: str) -> set[str]:
        return {c["name"] for c in inspector.get_columns(table)}

    assert {
        "id", "brand_name", "slug", "manufacturer_id", "dosage_form",
        "strength", "route", "pack_size", "is_discontinued",
        "import_fingerprint", "created_at", "updated_at",
    }.issubset(col_names("medicines"))
    assert {"id", "ingredient_name", "normalized_name", "created_at", "updated_at"}.issubset(col_names("ingredients"))
    assert {
        "medicine_id", "ingredient_id", "ingredient_strength",
        "strength_unit", "created_at", "updated_at",
    }.issubset(col_names("medicine_ingredients"))
    assert {"id", "name", "country", "created_at", "updated_at"}.issubset(col_names("manufacturers"))
    assert {
        "id", "medicine_id", "mrp", "selling_price", "price_per_unit",
        "source", "source_url", "verified", "last_updated", "created_at",
    }.issubset(col_names("medicine_prices"))
    assert {
        "id", "medicine_id", "source_name", "source_url", "licence", "imported_at",
    }.issubset(col_names("medicine_sources"))
    assert {"id", "name", "email", "password_hash", "created_at", "updated_at"}.issubset(col_names("users"))
    assert {"id", "user_id", "search_query", "created_at"}.issubset(col_names("search_history"))

    # Verify decimal/numeric precision on medicine_prices
    price_cols = {c["name"]: c for c in inspector.get_columns("medicine_prices")}
    for col_name in ("mrp", "selling_price", "price_per_unit"):
        assert price_cols[col_name]["type"].__class__.__name__ == "NUMERIC"

    # Verify essential active indexes are retained and redundant ones removed
    med_indexes = {idx["name"] for idx in inspector.get_indexes("medicines")}
    assert {"idx_medicines_brand_trgm", "idx_medicines_search_vector", "idx_medicines_composition_hash", "idx_medicines_manufacturer_id"}.issubset(med_indexes)
    assert {"idx_medicines_brand_name", "idx_medicines_brand_name_trgm", "idx_medicines_normalized_brand_name", "idx_medicines_category"}.isdisjoint(med_indexes)

    ing_indexes = {idx["name"] for idx in inspector.get_indexes("ingredients")}
    assert "ix_ingredients_normalized_name" in ing_indexes
    assert {"idx_ingredients_ingredient_name", "idx_ingredients_ingredient_name_trgm", "idx_ingredients_normalized_name_trgm"}.isdisjoint(ing_indexes)

    med_ing_indexes = {idx["name"] for idx in inspector.get_indexes("medicine_ingredients")}
    assert "idx_medicine_ingredients_ingredient_id" in med_ing_indexes
    assert "idx_medicine_ingredients_medicine_id" not in med_ing_indexes

    med_price_indexes = {idx["name"] for idx in inspector.get_indexes("medicine_prices")}
    assert {"idx_medicine_prices_medicine_id", "uq_medicine_prices_current_per_medicine"}.issubset(med_price_indexes)
    assert "idx_medicine_prices_verified" not in med_price_indexes

    med_src_indexes = {idx["name"] for idx in inspector.get_indexes("medicine_sources")}
    assert {"idx_medicine_sources_medicine_id", "idx_medicine_sources_source_name"}.isdisjoint(med_src_indexes)


def test_real_data_loaded_combination_and_duplicate_constraint_rolled_back() -> None:
    """Verify real dataset integrity and enforce duplicate/combination constraints inside a rolled-back transaction."""
    with engine.connect() as conn:
        tx = conn.begin()
        try:
            session = Session(bind=conn)
            # Confirm real data is present with unique slugs & populated combination medicines
            med_count = session.execute(text("SELECT count(*) FROM medicines")).scalar_one()
            distinct_slugs = session.execute(text("SELECT count(DISTINCT slug) FROM medicines")).scalar_one()
            combo_count = session.execute(
                text("SELECT count(*) FROM (SELECT medicine_id FROM medicine_ingredients GROUP BY medicine_id HAVING count(*) > 1) t")
            ).scalar_one()
            source_count = session.execute(text("SELECT count(*) FROM medicine_sources")).scalar_one()

            assert med_count > 250000
            assert distinct_slugs == med_count
            assert combo_count > 100000
            assert source_count == med_count

            # Test combination medicine + source + price + search_history in a rolled-back savepoint
            mfg = Manufacturer(name="__TestPharma__", normalized_name="__testpharma__", country="India")
            ing1 = Ingredient(ingredient_name="__TestAmox__", normalized_name="__testamox__")
            ing2 = Ingredient(ingredient_name="__TestClav__", normalized_name="__testclav__")
            user = User(name="Test Seeker", email="__test_seeker__@example.com", password_hash="hashed")
            session.add_all([mfg, ing1, ing2, user])
            session.flush()

            fp = compute_import_fingerprint("branded", None, "__testcombo__", "__testpharma__", "Tablet", "strip of 10 tablets", "hash123")
            med = Medicine(
                brand_name="__TestCombo__ 625 Tablet",
                normalized_brand_name="__testcombo__ 625 tablet",
                slug="testcombo-625-tablet-tx-check",
                category="branded",
                manufacturer_id=mfg.id,
                dosage_form="Tablet",
                strength="500mg + 125mg",
                route="Oral",
                pack_size=Decimal("10.000"),
                pack_unit="tablet",
                pack_label="strip of 10 tablets",
                composition_hash="hash123",
                import_fingerprint=fp,
            )
            session.add(med)
            session.flush()

            session.add_all([
                MedicineIngredient(
                    medicine_id=med.id,
                    ingredient_id=ing1.id,
                    ingredient_strength=Decimal("500.0000"),
                    strength_unit="mg",
                    raw_strength_text="500mg",
                    display_order=1,
                ),
                MedicineIngredient(
                    medicine_id=med.id,
                    ingredient_id=ing2.id,
                    ingredient_strength=Decimal("125.0000"),
                    strength_unit="mg",
                    raw_strength_text="125mg",
                    display_order=2,
                ),
                MedicinePrice(
                    medicine_id=med.id,
                    mrp=Decimal("120.50"),
                    selling_price=Decimal("98.00"),
                    price_per_unit=Decimal("12.0500"),
                    source="Test Verification Source",
                    source_url="https://example.org",
                    verified=True,
                    verification_status="verified",
                ),
                MedicineSource(
                    medicine_id=med.id,
                    source_name="Test Verification Source",
                    source_url="https://example.org",
                    licence="CC-BY-4.0",
                ),
                SearchHistory(
                    user_id=user.id,
                    search_query="Augmentin 625",
                    normalized_query="augmentin 625",
                    result_count=12,
                ),
            ])
            session.flush()

            # Duplicate import_fingerprint must be rejected by PostgreSQL
            nested = session.begin_nested()
            dup = Medicine(
                brand_name="__TestCombo__ 625 Tablet",
                normalized_brand_name="__testcombo__ 625 tablet",
                slug="testcombo-625-tablet-tx-check-2",
                category="branded",
                manufacturer_id=mfg.id,
                dosage_form="Tablet",
                strength="500mg + 125mg",
                route="Oral",
                pack_size=Decimal("10.000"),
                import_fingerprint=fp,
            )
            session.add(dup)
            with pytest.raises(IntegrityError):
                session.flush()
            nested.rollback()
        finally:
            tx.rollback()


def test_fastapi_health_check_verifies_postgresql_connection() -> None:
    with TestClient(app) as client:
        for endpoint in ("/health", "/api/v1/health"):
            response = client.get(endpoint)
            assert response.status_code == 200
            payload = response.json()
            assert payload["status"] == "ok"
            assert payload["database"] == "connected"


def test_aiven_tls_url_normalization_pool_limits_and_health_503() -> None:
    """Preserve Aiven verify-full TLS parameters, conservative pool limits, and 503 health fallback."""
    from sqlalchemy.exc import OperationalError

    from app.core.config import Settings
    from app.core.database import get_db

    aiven_settings = Settings(
        DATABASE_URL=(
            "postgres://avnadmin:secret%21pass@pg-demo.aivencloud.com:25060/defaultdb"
            "?sslmode=verify-full&sslrootcert=/etc/secrets/ca.pem"
        ),
        JWT_SECRET_KEY="A_very_strong_random_secret_key_for_unit_testing_only_123456",
    )
    assert aiven_settings.DATABASE_URL == (
        "postgresql+psycopg://avnadmin:secret%21pass@pg-demo.aivencloud.com:25060/defaultdb"
        "?sslmode=verify-full&sslrootcert=/etc/secrets/ca.pem"
    )
    assert aiven_settings.DB_POOL_SIZE == 3
    assert aiven_settings.DB_MAX_OVERFLOW == 4

    class _FailingSession:
        def execute(self, *_args, **_kwargs):
            raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    def _failing_db():
        yield _FailingSession()

    app.dependency_overrides[get_db] = _failing_db
    try:
        with TestClient(app) as client:
            res = client.get("/api/v1/health")
            assert res.status_code == 503
    finally:
        app.dependency_overrides.clear()

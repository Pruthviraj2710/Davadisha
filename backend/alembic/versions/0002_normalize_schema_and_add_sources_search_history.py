"""Normalize schema, add medicine_sources and search_history, enforce duplicate prevention.

Revision ID: 0002_normalize_schema
Revises: 0001_initial_schema
Create Date: 2026-12-03
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_normalize_schema"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Manufacturers: updated_at + name index
    op.add_column(
        "manufacturers",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("idx_manufacturers_name", "manufacturers", ["name"], unique=False)

    # 2. Rename active_ingredients -> ingredients (name -> ingredient_name)
    op.drop_index("idx_active_ingredients_name_trgm", table_name="active_ingredients")
    op.drop_index("ix_active_ingredients_normalized_name", table_name="active_ingredients")
    op.rename_table("active_ingredients", "ingredients")
    op.alter_column("ingredients", "name", new_column_name="ingredient_name")
    op.add_column(
        "ingredients",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_ingredients_normalized_name", "ingredients", ["normalized_name"], unique=True)
    op.create_index("idx_ingredients_ingredient_name", "ingredients", ["ingredient_name"], unique=False)
    op.create_index(
        "idx_ingredients_ingredient_name_trgm",
        "ingredients",
        ["ingredient_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"ingredient_name": "gin_trgm_ops"},
    )
    op.create_index(
        "idx_ingredients_normalized_name_trgm",
        "ingredients",
        ["normalized_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"normalized_name": "gin_trgm_ops"},
    )

    # 3. MedicineIngredients: strength_value -> ingredient_strength, timestamps, index
    op.alter_column("medicine_ingredients", "strength_value", new_column_name="ingredient_strength")
    op.add_column(
        "medicine_ingredients",
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.add_column(
        "medicine_ingredients",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("idx_medicine_ingredients_medicine_id", "medicine_ingredients", ["medicine_id"], unique=False)

    # 4. Medicines: add slug, strength, import_fingerprint; backfill & deduplicate
    op.add_column("medicines", sa.Column("slug", sa.String(length=400), nullable=True))
    op.add_column("medicines", sa.Column("strength", sa.String(length=255), nullable=True))
    op.add_column("medicines", sa.Column("import_fingerprint", sa.String(length=64), nullable=True))

    # Backfill strength summary (single or combination) from medicine_ingredients
    op.execute(
        """
        UPDATE medicines m
        SET strength = left(agg.strength_summary, 255)
        FROM (
            SELECT
                mi.medicine_id,
                string_agg(
                    coalesce(
                        nullif(trim(mi.raw_strength_text), ''),
                        trim(trailing '.' from trim(trailing '0' from mi.ingredient_strength::text))
                        || coalesce(mi.strength_unit, '')
                    ),
                    ' + ' ORDER BY mi.display_order
                ) AS strength_summary
            FROM medicine_ingredients mi
            GROUP BY mi.medicine_id
        ) agg
        WHERE m.id = agg.medicine_id
        """
    )

    # Backfill import_fingerprint deterministically
    op.execute(
        """
        UPDATE medicines m
        SET import_fingerprint = encode(
            sha256(
                convert_to(
                    CASE
                        WHEN m.jan_aushadhi_code IS NOT NULL THEN
                            'ja|' || lower(trim(m.jan_aushadhi_code))
                        ELSE
                            lower(trim(m.category))
                            || '|' || lower(trim(m.normalized_brand_name))
                            || '|' || lower(trim(coalesce(mfg.normalized_name, '')))
                            || '|' || lower(trim(coalesce(m.dosage_form, '')))
                            || '|' || lower(trim(coalesce(m.pack_label, '')))
                            || '|' || lower(trim(coalesce(m.composition_hash, '')))
                    END,
                    'UTF8'
                )
            ),
            'hex'
        )
        FROM (
            SELECT m2.id, mfg2.normalized_name
            FROM medicines m2
            LEFT JOIN manufacturers mfg2 ON mfg2.id = m2.manufacturer_id
        ) mfg
        WHERE m.id = mfg.id
        """
    )

    # Remove any pre-existing exact duplicate imported rows (keeping lowest id)
    op.execute(
        """
        DELETE FROM medicines m
        USING (
            SELECT id, row_number() OVER (PARTITION BY import_fingerprint ORDER BY id) AS rn
            FROM medicines
        ) dup
        WHERE m.id = dup.id AND dup.rn > 1
        """
    )

    # Backfill unique slugs cleanly across all rows
    op.execute(
        """
        WITH base AS (
            SELECT
                id,
                coalesce(
                    nullif(trim(both '-' from regexp_replace(lower(brand_name), '[^a-z0-9]+', '-', 'g')), ''),
                    'medicine'
                ) AS base_slug
            FROM medicines
        ),
        ranked AS (
            SELECT
                id,
                base_slug,
                row_number() OVER (PARTITION BY base_slug ORDER BY id) AS rn
            FROM base
        )
        UPDATE medicines m
        SET slug = CASE
            WHEN r.rn = 1 THEN left(r.base_slug, 400)
            ELSE left(r.base_slug, 375) || '-' || r.id::text
        END
        FROM ranked r
        WHERE m.id = r.id
        """
    )
    # Resolve any edge-case slug collision where '<base>-<id>' matched another existing base_slug
    op.execute(
        """
        WITH dup_slug AS (
            SELECT id, slug, row_number() OVER (PARTITION BY slug ORDER BY id) AS rn
            FROM medicines
        )
        UPDATE medicines m
        SET slug = left(d.slug, 370) || '-rec-' || d.id::text
        FROM dup_slug d
        WHERE m.id = d.id AND d.rn > 1
        """
    )

    op.alter_column("medicines", "slug", nullable=False)
    op.alter_column("medicines", "import_fingerprint", nullable=False)
    op.create_index("ix_medicines_slug", "medicines", ["slug"], unique=True)
    op.create_unique_constraint("uq_medicines_import_fingerprint", "medicines", ["import_fingerprint"])
    op.create_index("idx_medicines_brand_name", "medicines", ["brand_name"], unique=False)
    op.create_index("idx_medicines_normalized_brand_name", "medicines", ["normalized_brand_name"], unique=False)
    op.create_index("idx_medicines_manufacturer_id", "medicines", ["manufacturer_id"], unique=False)
    op.create_index(
        "idx_medicines_brand_name_trgm",
        "medicines",
        ["brand_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"brand_name": "gin_trgm_ops"},
    )

    # 5. MedicinePrices: selling_price, price_per_unit, source, source_url, verified, last_updated
    op.add_column("medicine_prices", sa.Column("selling_price", sa.Numeric(precision=12, scale=2), nullable=True))
    op.alter_column("medicine_prices", "unit_price", new_column_name="price_per_unit")
    op.alter_column("medicine_prices", "price_source", new_column_name="source")
    op.add_column("medicine_prices", sa.Column("source_url", sa.String(length=500), nullable=True))
    op.add_column(
        "medicine_prices",
        sa.Column("verified", sa.Boolean(), server_default="false", nullable=False),
    )
    op.alter_column("medicine_prices", "last_updated_at", new_column_name="last_updated")

    op.execute(
        """
        UPDATE medicine_prices
        SET
            verified = (verification_status = 'verified'),
            selling_price = CASE
                WHEN source = 'PMBI Jan Aushadhi Rate Card' THEN mrp
                ELSE NULL
            END,
            source_url = CASE
                WHEN source = 'PMBI Jan Aushadhi Rate Card' THEN 'https://janaushadhi.gov.in'
                WHEN source LIKE 'Indian Medicine Catalog%' THEN 'https://github.com/junioralive/Indian-Medicine-Dataset'
                ELSE NULL
            END
        """
    )

    op.create_check_constraint("ck_medicine_prices_mrp_non_negative", "medicine_prices", "mrp IS NULL OR mrp >= 0")
    op.create_check_constraint(
        "ck_medicine_prices_selling_price_non_negative",
        "medicine_prices",
        "selling_price IS NULL OR selling_price >= 0",
    )
    op.create_check_constraint(
        "ck_medicine_prices_price_per_unit_non_negative",
        "medicine_prices",
        "price_per_unit IS NULL OR price_per_unit >= 0",
    )
    op.create_index("idx_medicine_prices_verified", "medicine_prices", ["verified"], unique=False)

    # 6. MedicineSources table + backfill from existing real price provenance
    op.create_table(
        "medicine_sources",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("medicine_id", sa.BigInteger(), nullable=False),
        sa.Column("source_name", sa.String(length=200), nullable=False),
        sa.Column("source_url", sa.String(length=500), nullable=True),
        sa.Column("licence", sa.String(length=200), nullable=True),
        sa.Column("source_record_id", sa.String(length=120), nullable=True),
        sa.Column("import_batch_id", sa.BigInteger(), nullable=True),
        sa.Column("imported_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["import_batch_id"], ["data_import_batches.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["medicine_id"], ["medicines.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("medicine_id", "source_name", name="uq_medicine_sources_medicine_source"),
    )
    op.create_index("idx_medicine_sources_medicine_id", "medicine_sources", ["medicine_id"], unique=False)
    op.create_index("idx_medicine_sources_source_name", "medicine_sources", ["source_name"], unique=False)

    op.execute(
        """
        INSERT INTO medicine_sources (medicine_id, source_name, source_url, licence, source_record_id, imported_at)
        SELECT DISTINCT ON (mp.medicine_id, mp.source)
            mp.medicine_id,
            mp.source,
            mp.source_url,
            CASE
                WHEN mp.source = 'PMBI Jan Aushadhi Rate Card' THEN 'Public Government Rate Card (PMBI)'
                ELSE NULL
            END,
            coalesce(m.jan_aushadhi_code, mp.source_reference),
            mp.created_at
        FROM medicine_prices mp
        JOIN medicines m ON m.id = mp.medicine_id
        ORDER BY mp.medicine_id, mp.source, mp.id
        ON CONFLICT (medicine_id, source_name) DO NOTHING
        """
    )

    # 7. Users: full_name -> name, updated_at, widen role constraint
    op.alter_column("users", "full_name", new_column_name="name")
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint("ck_users_role", "users", "role IN ('admin', 'editor', 'user')")
    op.alter_column("users", "role", server_default="user")
    op.add_column(
        "users",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )

    # 8. SearchHistory table
    op.create_table(
        "search_history",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=True),
        sa.Column("search_query", sa.String(length=500), nullable=False),
        sa.Column("normalized_query", sa.String(length=500), nullable=True),
        sa.Column("result_count", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_search_history_user_id", "search_history", ["user_id"], unique=False)
    op.create_index("idx_search_history_query", "search_history", ["search_query"], unique=False)
    op.create_index("idx_search_history_normalized_query", "search_history", ["normalized_query"], unique=False)
    op.create_index("idx_search_history_created_at", "search_history", ["created_at"], unique=False)

    # 9. AuditLogs indexes
    op.create_index("idx_audit_logs_user_id", "audit_logs", ["user_id"], unique=False)
    op.create_index("idx_audit_logs_entity", "audit_logs", ["entity_type", "entity_id"], unique=False)


def downgrade() -> None:
    op.drop_index("idx_audit_logs_entity", table_name="audit_logs")
    op.drop_index("idx_audit_logs_user_id", table_name="audit_logs")

    op.drop_index("idx_search_history_created_at", table_name="search_history")
    op.drop_index("idx_search_history_normalized_query", table_name="search_history")
    op.drop_index("idx_search_history_query", table_name="search_history")
    op.drop_index("idx_search_history_user_id", table_name="search_history")
    op.drop_table("search_history")

    op.drop_column("users", "updated_at")
    op.alter_column("users", "role", server_default="editor")
    op.drop_constraint("ck_users_role", "users", type_="check")
    op.create_check_constraint("ck_users_role", "users", "role IN ('admin', 'editor')")
    op.alter_column("users", "name", new_column_name="full_name")

    op.drop_index("idx_medicine_sources_source_name", table_name="medicine_sources")
    op.drop_index("idx_medicine_sources_medicine_id", table_name="medicine_sources")
    op.drop_table("medicine_sources")

    op.drop_index("idx_medicine_prices_verified", table_name="medicine_prices")
    op.drop_constraint("ck_medicine_prices_price_per_unit_non_negative", "medicine_prices", type_="check")
    op.drop_constraint("ck_medicine_prices_selling_price_non_negative", "medicine_prices", type_="check")
    op.drop_constraint("ck_medicine_prices_mrp_non_negative", "medicine_prices", type_="check")
    op.alter_column("medicine_prices", "last_updated", new_column_name="last_updated_at")
    op.drop_column("medicine_prices", "verified")
    op.drop_column("medicine_prices", "source_url")
    op.alter_column("medicine_prices", "source", new_column_name="price_source")
    op.alter_column("medicine_prices", "price_per_unit", new_column_name="unit_price")
    op.drop_column("medicine_prices", "selling_price")

    op.drop_index("idx_medicines_brand_name_trgm", table_name="medicines")
    op.drop_index("idx_medicines_manufacturer_id", table_name="medicines")
    op.drop_index("idx_medicines_normalized_brand_name", table_name="medicines")
    op.drop_index("idx_medicines_brand_name", table_name="medicines")
    op.drop_constraint("uq_medicines_import_fingerprint", "medicines", type_="unique")
    op.drop_index("ix_medicines_slug", table_name="medicines")
    op.drop_column("medicines", "import_fingerprint")
    op.drop_column("medicines", "strength")
    op.drop_column("medicines", "slug")

    op.drop_index("idx_medicine_ingredients_medicine_id", table_name="medicine_ingredients")
    op.drop_column("medicine_ingredients", "updated_at")
    op.drop_column("medicine_ingredients", "created_at")
    op.alter_column("medicine_ingredients", "ingredient_strength", new_column_name="strength_value")

    op.drop_index("idx_ingredients_normalized_name_trgm", table_name="ingredients")
    op.drop_index("idx_ingredients_ingredient_name_trgm", table_name="ingredients")
    op.drop_index("idx_ingredients_ingredient_name", table_name="ingredients")
    op.drop_index("ix_ingredients_normalized_name", table_name="ingredients")
    op.drop_column("ingredients", "updated_at")
    op.alter_column("ingredients", "ingredient_name", new_column_name="name")
    op.rename_table("ingredients", "active_ingredients")
    op.create_index("ix_active_ingredients_normalized_name", "active_ingredients", ["normalized_name"], unique=True)
    op.create_index(
        "idx_active_ingredients_name_trgm",
        "active_ingredients",
        ["normalized_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"normalized_name": "gin_trgm_ops"},
    )

    op.drop_index("idx_manufacturers_name", table_name="manufacturers")
    op.drop_column("manufacturers", "updated_at")

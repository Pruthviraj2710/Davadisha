"""Initial normalized schema with FTS and pg_trgm indexes.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-03
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")

    op.create_table(
        "manufacturers",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("normalized_name", sa.String(length=255), nullable=False),
        sa.Column("country", sa.String(length=100), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("normalized_name"),
    )
    op.create_index("ix_manufacturers_normalized_name", "manufacturers", ["normalized_name"], unique=True)

    op.create_table(
        "active_ingredients",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("normalized_name", sa.String(length=255), nullable=False),
        sa.Column("therapeutic_class", sa.String(length=255), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("normalized_name"),
    )
    op.create_index("ix_active_ingredients_normalized_name", "active_ingredients", ["normalized_name"], unique=True)
    op.create_index(
        "idx_active_ingredients_name_trgm",
        "active_ingredients",
        ["normalized_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"normalized_name": "gin_trgm_ops"},
    )

    op.create_table(
        "medicines",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("brand_name", sa.String(length=350), nullable=False),
        sa.Column("normalized_brand_name", sa.String(length=350), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("jan_aushadhi_code", sa.String(length=64), nullable=True),
        sa.Column("manufacturer_id", sa.BigInteger(), nullable=True),
        sa.Column("dosage_form", sa.String(length=100), nullable=True),
        sa.Column("route", sa.String(length=100), nullable=True),
        sa.Column("pack_size", sa.Numeric(precision=12, scale=3), nullable=True),
        sa.Column("pack_unit", sa.String(length=64), nullable=True),
        sa.Column("pack_label", sa.String(length=200), nullable=True),
        sa.Column("composition_hash", sa.String(length=64), nullable=True),
        sa.Column("is_discontinued", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("search_vector", postgresql.TSVECTOR(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("category IN ('branded', 'generic', 'jan_aushadhi')", name="ck_medicines_category"),
        sa.ForeignKeyConstraint(["manufacturer_id"], ["manufacturers.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("jan_aushadhi_code"),
    )
    op.create_index("idx_medicines_category", "medicines", ["category"], unique=False)
    op.create_index("idx_medicines_composition_hash", "medicines", ["composition_hash"], unique=False)
    op.create_index("idx_medicines_search_vector", "medicines", ["search_vector"], unique=False, postgresql_using="gin")
    op.create_index(
        "idx_medicines_brand_trgm",
        "medicines",
        ["normalized_brand_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"normalized_brand_name": "gin_trgm_ops"},
    )

    op.create_table(
        "medicine_ingredients",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("medicine_id", sa.BigInteger(), nullable=False),
        sa.Column("ingredient_id", sa.BigInteger(), nullable=False),
        sa.Column("strength_value", sa.Numeric(precision=14, scale=4), nullable=True),
        sa.Column("strength_unit", sa.String(length=32), nullable=True),
        sa.Column("raw_strength_text", sa.String(length=120), nullable=True),
        sa.Column("display_order", sa.Integer(), server_default="1", nullable=False),
        sa.ForeignKeyConstraint(["ingredient_id"], ["active_ingredients.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["medicine_id"], ["medicines.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("medicine_id", "ingredient_id", name="uq_medicine_ingredient"),
    )
    op.create_index("idx_medicine_ingredients_ingredient_id", "medicine_ingredients", ["ingredient_id"], unique=False)

    op.create_table(
        "medicine_prices",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("medicine_id", sa.BigInteger(), nullable=False),
        sa.Column("mrp", sa.Numeric(precision=12, scale=2), nullable=True),
        sa.Column("unit_price", sa.Numeric(precision=14, scale=4), nullable=True),
        sa.Column("currency", sa.String(length=8), server_default="INR", nullable=False),
        sa.Column("price_source", sa.String(length=200), nullable=False),
        sa.Column("source_reference", sa.String(length=500), nullable=True),
        sa.Column("verification_status", sa.String(length=32), server_default="pending_review", nullable=False),
        sa.Column("is_current", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("last_updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "verification_status IN ('verified', 'unverified', 'pending_review', 'deprecated')",
            name="ck_medicine_prices_verification_status",
        ),
        sa.ForeignKeyConstraint(["medicine_id"], ["medicines.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_medicine_prices_medicine_id", "medicine_prices", ["medicine_id"], unique=False)
    op.create_index(
        "uq_medicine_prices_current_per_medicine",
        "medicine_prices",
        ["medicine_id"],
        unique=True,
        postgresql_where=sa.text("is_current = true"),
    )

    op.create_table(
        "users",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("full_name", sa.String(length=200), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=32), server_default="editor", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("role IN ('admin', 'editor')", name="ck_users_role"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("email"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "audit_logs",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.BigInteger(), nullable=True),
        sa.Column("entity_type", sa.String(length=64), nullable=False),
        sa.Column("entity_id", sa.BigInteger(), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("changes_payload", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )

    op.create_table(
        "data_import_batches",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("source_name", sa.String(length=200), nullable=False),
        sa.Column("file_name", sa.String(length=300), nullable=False),
        sa.Column("records_total", sa.Integer(), nullable=False),
        sa.Column("records_inserted", sa.Integer(), nullable=False),
        sa.Column("records_skipped", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("imported_by", sa.BigInteger(), nullable=True),
        sa.Column("imported_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["imported_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("data_import_batches")
    op.drop_table("audit_logs")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
    op.drop_index("uq_medicine_prices_current_per_medicine", table_name="medicine_prices")
    op.drop_index("idx_medicine_prices_medicine_id", table_name="medicine_prices")
    op.drop_table("medicine_prices")
    op.drop_index("idx_medicine_ingredients_ingredient_id", table_name="medicine_ingredients")
    op.drop_table("medicine_ingredients")
    op.drop_index("idx_medicines_brand_trgm", table_name="medicines")
    op.drop_index("idx_medicines_search_vector", table_name="medicines")
    op.drop_index("idx_medicines_composition_hash", table_name="medicines")
    op.drop_index("idx_medicines_category", table_name="medicines")
    op.drop_table("medicines")
    op.drop_index("idx_active_ingredients_name_trgm", table_name="active_ingredients")
    op.drop_index("ix_active_ingredients_normalized_name", table_name="active_ingredients")
    op.drop_table("active_ingredients")
    op.drop_index("ix_manufacturers_normalized_name", table_name="manufacturers")
    op.drop_table("manufacturers")

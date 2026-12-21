"""Drop 12 proven redundant or unused non-unique indexes for storage optimization.

Revision ID: 0004_drop_redundant_indexes
Revises: 0003_cleanup_constraints
Create Date: 2026-12-21
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0004_drop_redundant_indexes"
down_revision: Union[str, None] = "0003_cleanup_constraints"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index("idx_medicines_brand_name_trgm", table_name="medicines", if_exists=True)
    op.drop_index("idx_medicines_brand_name", table_name="medicines", if_exists=True)
    op.drop_index("idx_medicines_normalized_brand_name", table_name="medicines", if_exists=True)
    op.drop_index("idx_medicines_category", table_name="medicines", if_exists=True)

    op.drop_index("idx_medicine_ingredients_medicine_id", table_name="medicine_ingredients", if_exists=True)
    op.drop_index("idx_medicine_sources_medicine_id", table_name="medicine_sources", if_exists=True)
    op.drop_index("idx_medicine_sources_source_name", table_name="medicine_sources", if_exists=True)
    op.drop_index("idx_medicine_prices_verified", table_name="medicine_prices", if_exists=True)

    op.drop_index("idx_manufacturers_name", table_name="manufacturers", if_exists=True)
    op.drop_index("idx_ingredients_ingredient_name_trgm", table_name="ingredients", if_exists=True)
    op.drop_index("idx_ingredients_normalized_name_trgm", table_name="ingredients", if_exists=True)
    op.drop_index("idx_ingredients_ingredient_name", table_name="ingredients", if_exists=True)


def downgrade() -> None:
    op.create_index("idx_ingredients_ingredient_name", "ingredients", ["ingredient_name"], unique=False)
    op.create_index(
        "idx_ingredients_normalized_name_trgm",
        "ingredients",
        ["normalized_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"normalized_name": "gin_trgm_ops"},
    )
    op.create_index(
        "idx_ingredients_ingredient_name_trgm",
        "ingredients",
        ["ingredient_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"ingredient_name": "gin_trgm_ops"},
    )
    op.create_index("idx_manufacturers_name", "manufacturers", ["name"], unique=False)

    op.create_index("idx_medicine_prices_verified", "medicine_prices", ["verified"], unique=False)
    op.create_index("idx_medicine_sources_source_name", "medicine_sources", ["source_name"], unique=False)
    op.create_index("idx_medicine_sources_medicine_id", "medicine_sources", ["medicine_id"], unique=False)
    op.create_index("idx_medicine_ingredients_medicine_id", "medicine_ingredients", ["medicine_id"], unique=False)

    op.create_index("idx_medicines_category", "medicines", ["category"], unique=False)
    op.create_index("idx_medicines_normalized_brand_name", "medicines", ["normalized_brand_name"], unique=False)
    op.create_index("idx_medicines_brand_name", "medicines", ["brand_name"], unique=False)
    op.create_index(
        "idx_medicines_brand_name_trgm",
        "medicines",
        ["brand_name"],
        unique=False,
        postgresql_using="gin",
        postgresql_ops={"brand_name": "gin_trgm_ops"},
    )

"""Drop redundant unique constraints superseded by unique indexes.

Revision ID: 0003_cleanup_constraints
Revises: 0002_normalize_schema
Create Date: 2026-12-03
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003_cleanup_constraints"
down_revision: Union[str, None] = "0002_normalize_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint("active_ingredients_normalized_name_key", "ingredients", type_="unique")
    op.drop_constraint("manufacturers_normalized_name_key", "manufacturers", type_="unique")
    op.drop_constraint("users_email_key", "users", type_="unique")


def downgrade() -> None:
    op.create_unique_constraint("users_email_key", "users", ["email"])
    op.create_unique_constraint("manufacturers_normalized_name_key", "manufacturers", ["normalized_name"])
    op.create_unique_constraint("active_ingredients_normalized_name_key", "ingredients", ["normalized_name"])

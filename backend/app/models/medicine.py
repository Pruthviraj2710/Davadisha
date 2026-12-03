from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import TSVECTOR
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Manufacturer(Base):
    """Pharmaceutical manufacturer or marketing entity."""

    __tablename__ = "manufacturers"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    country: Mapped[str | None] = mapped_column(String(100), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    medicines: Mapped[list["Medicine"]] = relationship("Medicine", back_populates="manufacturer")


class ActiveIngredient(Base):
    """Normalized active pharmaceutical ingredient (API / salt)."""

    __tablename__ = "active_ingredients"
    __table_args__ = (
        Index(
            "idx_active_ingredients_name_trgm",
            "normalized_name",
            postgresql_using="gin",
            postgresql_ops={"normalized_name": "gin_trgm_ops"},
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    therapeutic_class: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    medicine_links: Mapped[list["MedicineIngredient"]] = relationship(
        "MedicineIngredient",
        back_populates="ingredient",
    )


class Medicine(Base):
    """Branded, generic, or Jan Aushadhi medicine product record."""

    __tablename__ = "medicines"
    __table_args__ = (
        CheckConstraint("category IN ('branded', 'generic', 'jan_aushadhi')", name="ck_medicines_category"),
        Index("idx_medicines_search_vector", "search_vector", postgresql_using="gin"),
        Index(
            "idx_medicines_brand_trgm",
            "normalized_brand_name",
            postgresql_using="gin",
            postgresql_ops={"normalized_brand_name": "gin_trgm_ops"},
        ),
        Index("idx_medicines_composition_hash", "composition_hash"),
        Index("idx_medicines_category", "category"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    brand_name: Mapped[str] = mapped_column(String(350), nullable=False)
    normalized_brand_name: Mapped[str] = mapped_column(String(350), nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False)
    jan_aushadhi_code: Mapped[str | None] = mapped_column(String(64), nullable=True, unique=True)
    manufacturer_id: Mapped[int | None] = mapped_column(
        BigInteger,
        ForeignKey("manufacturers.id", ondelete="SET NULL"),
        nullable=True,
    )
    dosage_form: Mapped[str | None] = mapped_column(String(100), nullable=True)
    route: Mapped[str | None] = mapped_column(String(100), nullable=True)
    pack_size: Mapped[Decimal | None] = mapped_column(Numeric(12, 3), nullable=True)
    pack_unit: Mapped[str | None] = mapped_column(String(64), nullable=True)
    pack_label: Mapped[str | None] = mapped_column(String(200), nullable=True)
    composition_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_discontinued: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    search_vector: Mapped[str | None] = mapped_column(TSVECTOR, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    manufacturer: Mapped[Manufacturer | None] = relationship("Manufacturer", back_populates="medicines")
    ingredients: Mapped[list["MedicineIngredient"]] = relationship(
        "MedicineIngredient",
        back_populates="medicine",
        cascade="all, delete-orphan",
        order_by="MedicineIngredient.display_order",
    )
    prices: Mapped[list["MedicinePrice"]] = relationship(
        "MedicinePrice",
        back_populates="medicine",
        cascade="all, delete-orphan",
        order_by="MedicinePrice.last_updated_at.desc()",
    )


class MedicineIngredient(Base):
    """Junction mapping medicines to one or more active ingredients with strength."""

    __tablename__ = "medicine_ingredients"
    __table_args__ = (
        UniqueConstraint("medicine_id", "ingredient_id", name="uq_medicine_ingredient"),
        Index("idx_medicine_ingredients_ingredient_id", "ingredient_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    medicine_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("medicines.id", ondelete="CASCADE"),
        nullable=False,
    )
    ingredient_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("active_ingredients.id", ondelete="RESTRICT"),
        nullable=False,
    )
    strength_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    strength_unit: Mapped[str | None] = mapped_column(String(32), nullable=True)
    raw_strength_text: Mapped[str | None] = mapped_column(String(120), nullable=True)
    display_order: Mapped[int] = mapped_column(Integer, default=1, server_default="1", nullable=False)

    medicine: Mapped[Medicine] = relationship("Medicine", back_populates="ingredients")
    ingredient: Mapped[ActiveIngredient] = relationship("ActiveIngredient", back_populates="medicine_links")


class MedicinePrice(Base):
    """Price record with provenance, verification status, and historical tracking."""

    __tablename__ = "medicine_prices"
    __table_args__ = (
        CheckConstraint(
            "verification_status IN ('verified', 'unverified', 'pending_review', 'deprecated')",
            name="ck_medicine_prices_verification_status",
        ),
        Index(
            "uq_medicine_prices_current_per_medicine",
            "medicine_id",
            unique=True,
            postgresql_where="is_current = true",
        ),
        Index("idx_medicine_prices_medicine_id", "medicine_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    medicine_id: Mapped[int] = mapped_column(
        BigInteger,
        ForeignKey("medicines.id", ondelete="CASCADE"),
        nullable=False,
    )
    mrp: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    currency: Mapped[str] = mapped_column(String(8), default="INR", server_default="INR", nullable=False)
    price_source: Mapped[str] = mapped_column(String(200), nullable=False)
    source_reference: Mapped[str | None] = mapped_column(String(500), nullable=True)
    verification_status: Mapped[str] = mapped_column(
        String(32),
        default="pending_review",
        server_default="pending_review",
        nullable=False,
    )
    is_current: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true", nullable=False)
    last_updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    medicine: Mapped[Medicine] = relationship("Medicine", back_populates="prices")
